import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ConfigContext, ExpoConfig } from 'expo/config';

const SOURCE_ROOTS = new Set([
  'app',
  'components',
  'hooks',
  'utils',
  'api',
  'rss',
  'features',
  'storage',
  'store',
  'types',
  'constants',
]);
const EXCLUDED_DIRECTORIES = new Set([
  'fixtures',
  'tests',
  '__tests__',
  '__mocks__',
  'assets',
  'node_modules',
  'build',
  'dist',
  'vendor',
]);

function isSourceSegment(segment: string): boolean {
  return (
    !segment.startsWith('.') &&
    /^[\w()[\]+.-]+$/.test(segment) &&
    !EXCLUDED_DIRECTORIES.has(segment) &&
    !/(?:^|[._-])(?:config|env|secrets?|credentials?)(?:[._-]|$)/i.test(segment)
  );
}

interface DiagnosticsManifest {
  commit?: string;
  sourceFingerprint?: string;
  sourceFiles?: string[];
}

/** Only publish source paths and content hashes, never file contents or paths outside the repo. */
export function createDiagnosticsManifest(root: string): DiagnosticsManifest {
  const manifest: DiagnosticsManifest = {};
  try {
    const commit = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: root,
      encoding: 'utf8',
      timeout: 2_000,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (/^[a-f0-9]{40}$/i.test(commit)) manifest.commit = commit.toLowerCase();
  } catch {
    // Source archives and EAS uploads need not contain Git metadata.
  }

  try {
    const files: string[] = [];
    function visit(relative: string): void {
      const absolute = join(root, relative);
      if (!existsSync(absolute)) return;
      const stat = lstatSync(absolute);
      // Never follow symlinks: source paths cannot grant access outside the repo.
      if (stat.isSymbolicLink()) return;
      if (stat.isDirectory()) {
        for (const name of readdirSync(absolute).sort()) {
          if (relative === 'src' && !SOURCE_ROOTS.has(name)) continue;
          if (isSourceSegment(name)) visit(`${relative}/${name}`);
        }
      } else if (
        stat.isFile() &&
        relative.length <= 240 &&
        /\.(?:[cm]?jsx?|tsx?|swift|m|mm|h|java|kt)$/.test(relative) &&
        !/\.(?:test|spec)\.[^/]+$/.test(relative)
      ) {
        files.push(relative);
      }
    }
    for (const directory of ['src', 'modules']) visit(directory);
    if (files.length > 0) {
      const hash = createHash('sha256');
      for (const file of files.sort()) {
        const contents = readFileSync(join(root, file));
        hash.update(`${file}\0${contents.length}\0`);
        hash.update(contents);
      }
      manifest.sourceFiles = files;
      manifest.sourceFingerprint = hash.digest('hex').slice(0, 24);
    }
  } catch {
    // Diagnostics must not prevent configuration/builds if source access fails.
  }
  return manifest;
}

const firebasePluginNames = new Set([
  '@react-native-firebase/app',
  '@react-native-firebase/analytics',
]);

function existingPath(value: string | undefined): string | undefined {
  return value && existsSync(value) ? value : undefined;
}

function configurePlugins(
  plugins: ExpoConfig['plugins'],
  options: {
    firebaseAnalyticsEnabled: boolean;
    sentryPluginConfig: Record<string, string> | null;
  },
): ExpoConfig['plugins'] {
  if (!plugins) return plugins;
  return plugins.flatMap((plugin) => {
    const pluginName = Array.isArray(plugin) ? plugin[0] : plugin;
    if (
      typeof pluginName === 'string' &&
      firebasePluginNames.has(pluginName) &&
      !options.firebaseAnalyticsEnabled
    ) {
      return [];
    }
    if (pluginName === '@sentry/react-native') {
      if (!options.sentryPluginConfig) {
        return [];
      }
      return [['@sentry/react-native', options.sentryPluginConfig]];
    }
    return [plugin];
  });
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const baseConfig = config as ExpoConfig;
  // ZFeed 默认关闭远程遥测；仅显式打开 EXPO_PUBLIC_TELEMETRY_REMOTE_ENABLED 时才装配。
  const telemetryRemoteEnabled =
    process.env.EXPO_PUBLIC_TELEMETRY_REMOTE_ENABLED === 'true';
  const firebaseAnalyticsEnabled =
    telemetryRemoteEnabled &&
    process.env.EXPO_PUBLIC_FIREBASE_ANALYTICS_ENABLED === 'true';
  const androidGoogleServicesFile = firebaseAnalyticsEnabled
    ? existingPath(process.env.GOOGLE_SERVICES_JSON)
    : undefined;
  const iosGoogleServicesFile = firebaseAnalyticsEnabled
    ? existingPath(process.env.GOOGLE_SERVICE_INFO_PLIST)
    : undefined;
  const sentryDsn = telemetryRemoteEnabled
    ? process.env.EXPO_PUBLIC_SENTRY_DSN?.trim()
    : undefined;
  const sentryOrganization = process.env.SENTRY_ORG?.trim();
  const sentryProject = process.env.SENTRY_PROJECT?.trim();
  const sentryUrl = process.env.SENTRY_URL?.trim();
  const sentryPluginConfig =
    sentryDsn && sentryOrganization && sentryProject
      ? {
          organization: sentryOrganization,
          project: sentryProject,
          ...(sentryUrl ? { url: sentryUrl } : {}),
        }
      : null;

  return {
    ...baseConfig,
    name: baseConfig.name,
    plugins: configurePlugins(baseConfig.plugins, {
      firebaseAnalyticsEnabled,
      sentryPluginConfig,
    }),
    android: {
      ...baseConfig.android,
      ...(androidGoogleServicesFile
        ? { googleServicesFile: androidGoogleServicesFile }
        : {}),
    },
    ios: {
      ...baseConfig.ios,
      ...(iosGoogleServicesFile
        ? { googleServicesFile: iosGoogleServicesFile }
        : {}),
    },
    extra: {
      ...baseConfig.extra,
      diagnostics: createDiagnosticsManifest(__dirname),
      telemetryRemoteEnabled,
      firebaseAnalyticsEnabled,
      ...(sentryDsn ? { sentryDsn } : {}),
    },
  };
};
