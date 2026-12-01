import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';

const DATABASE_NAME = 'local-data.db';
const DATABASE_VERSION = 7;

interface UserVersionRow {
  user_version: number;
}

interface DatabaseMigration {
  version: number;
  sql: string;
}

const MIGRATIONS: DatabaseMigration[] = [
  {
    version: 1,
    sql: `
      CREATE TABLE recent_feed_exposures (
        account_key TEXT NOT NULL CHECK (length(account_key) > 0),
        feed_type TEXT NOT NULL CHECK (length(feed_type) > 0),
        content_type TEXT NOT NULL CHECK (length(content_type) > 0),
        content_id TEXT NOT NULL CHECK (length(content_id) > 0),
        last_exposed_at INTEGER NOT NULL,
        PRIMARY KEY (account_key, feed_type, content_type, content_id)
      );
      CREATE INDEX recent_feed_exposures_context_time_idx
        ON recent_feed_exposures (
          account_key,
          feed_type,
          last_exposed_at DESC
        );
      CREATE INDEX recent_feed_exposures_account_content_idx
        ON recent_feed_exposures (
          account_key,
          content_type,
          content_id,
          last_exposed_at DESC
        );
      CREATE INDEX recent_feed_exposures_time_idx
        ON recent_feed_exposures (last_exposed_at DESC);
    `,
  },
  {
    version: 2,
    sql: `
      CREATE TABLE feed_cache (
        account_key TEXT NOT NULL CHECK (length(account_key) > 0),
        feed_type TEXT NOT NULL CHECK (length(feed_type) > 0),
        items_json TEXT NOT NULL,
        next_url TEXT,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (account_key, feed_type)
      );
    `,
  },
  {
    version: 3,
    sql: `
      DELETE FROM feed_cache WHERE feed_type <> 'recommend';
    `,
  },
  {
    version: 4,
    sql: `
      CREATE TABLE publishing_drafts (
        account_key TEXT NOT NULL CHECK (length(account_key) > 0),
        draft_key TEXT NOT NULL CHECK (length(draft_key) > 0),
        value_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (account_key, draft_key)
      );
    `,
  },
  {
    version: 5,
    sql: `
      CREATE TABLE rss_account_meta (
        account_id TEXT PRIMARY KEY CHECK (length(account_id) > 0),
        initialized_defaults INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE rss_feeds (
        account_id TEXT NOT NULL CHECK (length(account_id) > 0),
        id TEXT NOT NULL CHECK (length(id) > 0),
        url TEXT NOT NULL CHECK (length(url) > 0),
        remote_id TEXT,
        site_url TEXT,
        title TEXT NOT NULL,
        description TEXT,
        icon_url TEXT,
        folder_name TEXT,
        etag TEXT,
        last_modified TEXT,
        last_fetched_at INTEGER,
        last_error TEXT,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (account_id, id),
        UNIQUE (account_id, url)
      );

      CREATE INDEX rss_feeds_account_folder_idx
        ON rss_feeds (account_id, folder_name, created_at);

      CREATE TABLE rss_articles (
        account_id TEXT NOT NULL CHECK (length(account_id) > 0),
        id TEXT NOT NULL CHECK (length(id) > 0),
        remote_id TEXT,
        feed_id TEXT NOT NULL CHECK (length(feed_id) > 0),
        feed_title TEXT NOT NULL,
        feed_icon_url TEXT,
        folder_name TEXT,
        guid TEXT NOT NULL,
        title TEXT NOT NULL,
        link TEXT NOT NULL,
        author TEXT,
        summary TEXT NOT NULL,
        content_html TEXT NOT NULL,
        cover_image TEXT,
        published_at INTEGER NOT NULL,
        fetched_at INTEGER NOT NULL,
        is_read INTEGER NOT NULL DEFAULT 0,
        is_starred INTEGER NOT NULL DEFAULT 0,
        read_at INTEGER,
        categories_json TEXT NOT NULL DEFAULT '[]',
        PRIMARY KEY (account_id, id)
      );

      CREATE INDEX rss_articles_account_published_idx
        ON rss_articles (account_id, published_at DESC);
      CREATE INDEX rss_articles_account_unread_idx
        ON rss_articles (account_id, is_read, published_at DESC);
      CREATE INDEX rss_articles_account_starred_idx
        ON rss_articles (account_id, is_starred, published_at DESC);
      CREATE INDEX rss_articles_account_feed_idx
        ON rss_articles (account_id, feed_id, published_at DESC);
      CREATE INDEX rss_articles_account_read_at_idx
        ON rss_articles (account_id, read_at DESC);
    `,
  },
  {
    version: 6,
    sql: `
      ALTER TABLE rss_articles
        ADD COLUMN read_sync_pending INTEGER NOT NULL DEFAULT 0;
      CREATE INDEX rss_articles_account_pending_idx
        ON rss_articles (account_id, read_sync_pending);
      CREATE INDEX rss_articles_account_link_idx
        ON rss_articles (account_id, link);
    `,
  },
  {
    version: 7,
    sql: `
      ALTER TABLE rss_feeds
        ADD COLUMN offline_cache INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE rss_feeds
        ADD COLUMN last_cached_at INTEGER;
      ALTER TABLE rss_articles
        ADD COLUMN is_cached INTEGER NOT NULL DEFAULT 0;
      CREATE INDEX rss_articles_account_cache_idx
        ON rss_articles (account_id, feed_id, is_cached, published_at DESC);
    `,
  },
];

/**
 * Shared SQLite entry point for bounded local application data.
 */
class LocalDatabase {
  private databasePromise: Promise<SQLiteDatabase> | null = null;
  private operationChain: Promise<void> = Promise.resolve();

  run<T>(operation: (database: SQLiteDatabase) => Promise<T>): Promise<T> {
    const result = this.operationChain.then(async () => {
      const database = await this.open();
      return operation(database);
    });
    this.operationChain = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  private async open(): Promise<SQLiteDatabase> {
    if (!this.databasePromise) {
      this.databasePromise = this.openAndMigrate().catch((error) => {
        this.databasePromise = null;
        throw error;
      });
    }
    return this.databasePromise;
  }

  private async openAndMigrate(): Promise<SQLiteDatabase> {
    const database = await openDatabaseAsync(DATABASE_NAME);

    try {
      await database.execAsync(`
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;
        PRAGMA busy_timeout = 5000;
      `);

      const versionRow = await database.getFirstAsync<UserVersionRow>(
        'PRAGMA user_version',
      );
      const currentVersion = versionRow?.user_version ?? 0;
      if (currentVersion > DATABASE_VERSION) {
        throw new Error(
          `Local database version ${currentVersion} is newer than supported version ${DATABASE_VERSION}`,
        );
      }

      for (const migration of MIGRATIONS) {
        if (migration.version <= currentVersion) continue;
        await database.withTransactionAsync(async () => {
          await database.execAsync(migration.sql);
          await database.execAsync(
            `PRAGMA user_version = ${migration.version}`,
          );
        });
      }

      return database;
    } catch (error) {
      await database.closeAsync().catch(() => undefined);
      throw error;
    }
  }
}

export const localDatabase = new LocalDatabase();
