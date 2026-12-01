import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { colors } from '@/constants/designTokens';
import {
  type ReadingBackground,
  type SurfaceStyle,
  type TextContrast,
  UNREAD_BADGE_STYLE_OPTIONS,
  type UnreadBadgeStyle,
} from '@/constants/theme';
import type { RichContentRenderer } from '@/features/rich-content';
import type { FilterMode } from '@/utils/feedFilter';
import { normalizeFeedRegexPatterns } from '@/utils/feedRegex';

export type { RichContentRenderer } from '@/features/rich-content';

// Keep startup readiness out of the persisted user preferences. A failed read
// must also release the splash screen, using the in-memory defaults.
export const useInitialSettingsReady = create<boolean>(() => false);

const settingsStorage = {
  getItem: (name: string) => SecureStore.getItemAsync(name),
  setItem: (name: string, value: string) =>
    SecureStore.setItemAsync(name, value),
  removeItem: (name: string) => SecureStore.deleteItemAsync(name),
};

/** Returns true only for a complete, well-formed 6-digit hex color like "#0084ff" */
function isValidHex(color: unknown): color is string {
  if (typeof color !== 'string') return false;
  return /^#[0-9a-fA-F]{6}$/.test(color);
}

/** Sanitize a color value: returns the color if valid, null otherwise */
function sanitizeColor(color: unknown): string | null {
  return isValidHex(color) ? color.toLowerCase() : null;
}

function normalizePersistedSettingsState(
  value: unknown,
): Record<string, unknown> {
  return value && typeof value === 'object'
    ? { ...(value as Record<string, unknown>) }
    : {};
}

const VALID_FILTER_MODES: ReadonlyArray<FilterMode> = ['collapse', 'hide'];
const VALID_READING_BACKGROUNDS: ReadonlyArray<ReadingBackground> = [
  'default',
  'soft',
  'warm',
  'dim',
];
const VALID_TEXT_CONTRASTS: ReadonlyArray<TextContrast> = ['standard', 'high'];
const VALID_SURFACE_STYLES: ReadonlyArray<SurfaceStyle> = ['layered', 'flat'];
const DEFAULT_LARGE_SCREEN_LIST_RATIO = 1 / 3;
const DEFAULT_ARTICLE_RETENTION_DAYS = 30;
const VALID_TAB_KEYS: ReadonlyArray<TabKey> = [
  'recommend',
  'all',
  'unread',
  'today',
  'starred',
  'subscriptions',
  'profile',
];

function normalizeTabKeys(value: unknown): TabKey[] {
  if (!Array.isArray(value)) {
    return ['recommend', 'unread', 'subscriptions', 'profile'];
  }
  const filtered = value.filter(
    (item): item is TabKey =>
      typeof item === 'string' && (VALID_TAB_KEYS as string[]).includes(item),
  );
  if (!filtered.includes('profile')) filtered.push('profile');
  return Array.from(new Set(filtered));
}

function normalizeArticleRetentionDays(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_ARTICLE_RETENTION_DAYS;
  }
  return Math.max(7, Math.min(365, Math.round(value)));
}

export type LargeScreenLayoutMode = 'auto' | 'single' | 'dual';

function normalizeLargeScreenLayoutMode(value: unknown): LargeScreenLayoutMode {
  return value === 'single' || value === 'dual' ? value : 'auto';
}

function normalizeLargeScreenListRatio(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(0.6, Math.max(0.2, value))
    : DEFAULT_LARGE_SCREEN_LIST_RATIO;
}

function isValidFilterMode(v: unknown): v is FilterMode {
  return typeof v === 'string' && (VALID_FILTER_MODES as string[]).includes(v);
}

function isValidReadingBackground(v: unknown): v is ReadingBackground {
  return (
    typeof v === 'string' && (VALID_READING_BACKGROUNDS as string[]).includes(v)
  );
}

function isValidTextContrast(v: unknown): v is TextContrast {
  return (
    typeof v === 'string' && (VALID_TEXT_CONTRASTS as string[]).includes(v)
  );
}

function isValidSurfaceStyle(v: unknown): v is SurfaceStyle {
  return (
    typeof v === 'string' && (VALID_SURFACE_STYLES as string[]).includes(v)
  );
}

export type AnswerReadingMode = 'detail' | 'preview-list';

type AndroidFeedbackType = 'ripple' | 'opacity' | 'scale-opacity';

function resolveAndroidFeedbackType(value: unknown): AndroidFeedbackType {
  if (value === 'ripple' || value === 'opacity' || value === 'scale-opacity') {
    return value;
  }
  return Platform.OS === 'android' &&
    Platform.Version >= 24 &&
    Platform.Version <= 27
    ? 'opacity'
    : 'ripple';
}

export function getPressFeedbackMode(
  settings: Pick<
    AppSettings,
    | 'performanceMode'
    | 'eInkMode'
    | 'enablePressFeedback'
    | 'androidFeedbackType'
  >,
): AndroidFeedbackType | 'none' {
  if (settings.eInkMode || settings.enablePressFeedback === false)
    return 'none';
  if (settings.performanceMode) return 'opacity';
  return Platform.OS === 'android'
    ? resolveAndroidFeedbackType(settings.androidFeedbackType)
    : 'scale-opacity';
}

function isValidAnswerReadingMode(value: unknown): value is AnswerReadingMode {
  return value === 'detail' || value === 'preview-list';
}

/** 双击正文快捷动作；undefined 表示尚未配置，首次双击会弹出引导 Sheet。 */
export type DoubleTapAction = 'off' | 'star' | 'read';

function isValidDoubleTapAction(value: unknown): value is DoubleTapAction {
  return value === 'off' || value === 'star' || value === 'read';
}

function isValidUnreadBadgeStyle(value: unknown): value is UnreadBadgeStyle {
  return UNREAD_BADGE_STYLE_OPTIONS.some((option) => option.value === value);
}

function isValidRichContentRenderer(v: unknown): v is RichContentRenderer {
  return v === 'webview' || v === 'native-v2';
}

export type TabKey =
  | 'recommend'
  | 'all'
  | 'unread'
  | 'today'
  | 'starred'
  | 'subscriptions'
  | 'profile';

export interface AppSettings {
  fontSizeScale: number;
  lineHeightScale: number;
  primaryColor: string | null;
  readingBackground: ReadingBackground;
  textContrast: TextContrast;
  surfaceStyle: SurfaceStyle;
  visibleTabs: TabKey[];
  defaultTab: TabKey;
  borderRadius: number;
  richContentRenderer: RichContentRenderer;
  /** 正文图片加载作者上传的原文件（若可用）。 */
  removeImageWatermark: boolean;
  imageLoadingMode: 'auto' | 'manual';
  /** 显示正文中的高亮标注。 */
  enableSegmentTap: boolean;
  /** 保留排版阅读模式字段以兼容主题预览设置。 */
  answerReadingMode: AnswerReadingMode;
  /**
   * 双击文章正文的动作；未配置(undefined)时首次双击弹出引导 Sheet。
   */
  doubleTapAction?: DoubleTapAction;
  /** 打开文章详情后自动标记为已读。 */
  autoMarkReadOnOpen: boolean;
  /** 启动应用时自动同步当前订阅源。 */
  autoRefreshOnLaunch: boolean;
  /** 前台闲时自动后台增量刷新订阅（支持本地 RSS / Inoreader / Feedly）。 */
  backgroundSyncEnabled: boolean;
  /** 后台异步预缓存未读及指定订阅文章正文。 */
  backgroundCacheArticles: boolean;
  /** 已读未星标文章的本地保留天数（7 ~ 365 天）。 */
  articleRetentionDays: number;
  /** 简化信息流卡片与按压效果。 */
  performanceMode: boolean;
  /** 墨水屏模式：纯黑白高对比配色、关闭动画与按压效果。 */
  eInkMode: boolean;
  /** 使用设备音量键上下滚动屏幕。 */
  volumeKeyScroll: boolean;
  /** 是否开启按压时的水波纹、缩放与透明度变化 */
  enablePressFeedback: boolean;
  /** 仅透明度和缩放模式按压时的不透明度 (0.5 ~ 1.0) */
  pressOpacity: number;
  /** 缩放模式按压时的缩放比例 (0.88 ~ 1.0) */
  pressScale: number;
  /** Android 按压时使用水波纹、透明度或缩放反馈。 */
  androidFeedbackType: AndroidFeedbackType;
  /** Android 单栏侧滑返回时预览上一页。 */
  androidPredictiveBackEnabled: boolean;
  /** 是否开启应用内震动反馈 */
  enableHapticFeedback: boolean;
  /** 订阅未读角标样式 */
  unreadBadgeStyle: UnreadBadgeStyle;
  /** iOS 是否使用系统原生界面与底部 Tab（iOS 26+ 显示 Liquid Glass） */
  useNativeIOSBottomTabs: boolean;
  /** 自动跟随窗口宽度，或固定使用单栏、双栏。 */
  largeScreenLayoutMode: LargeScreenLayoutMode;
  /** 双栏中列表占可用宽度的比例。 */
  largeScreenListRatio: number;
  /** 是否开启阅读历史记录 */
  enableBrowseHistory: boolean;

  // —— 本地内容过滤（见 utils/feedFilter.ts）——
  /** 本地内容过滤总开关，默认开启。 */
  enableLocalFeedFilter: boolean;
  /** 针对标题与正文纯文本的自定义 RE2 正则规则。 */
  filterRegexPatterns: string[];
  /** 被过滤内容的展示方式：折叠占位（默认）或直接隐藏。 */
  filterMode: FilterMode;
  /** 折叠模式下是否在占位行上显示原因文案。 */
  filterShowReason: boolean;
  /** 过滤明确标注推广/赞助或含广告追踪域名的文章。 */
  filterBlockSponsored: boolean;
  /** 过滤正文过短（不足 24 字）或仅有标题的空壳条目。 */
  filterBlockEmptyBody: boolean;
  /** 星标文章豁免本地过滤规则。 */
  filterKeepStarred: boolean;
  /** 首页推荐流排序：时间 / 未读优先 / 随机。 */
  homeFeedSort: 'time' | 'unreadFirst' | 'random';
  /** RSSHub 实例根地址，默认官方 https://rsshub.app */
  rsshubInstanceUrl: string;
}
interface SettingsState extends AppSettings {
  updateSettings: (settings: Partial<AppSettings>) => void;
  resetSettings: () => void;
}

const DEFAULT_SETTINGS: AppSettings = {
  fontSizeScale: 1.0,
  lineHeightScale: 1.5,
  primaryColor: colors.light.primary,
  readingBackground: 'default',
  textContrast: 'standard',
  surfaceStyle: 'layered',
  visibleTabs: ['recommend', 'unread', 'subscriptions', 'profile'],
  defaultTab: 'recommend',
  borderRadius: 12,
  richContentRenderer: 'native-v2',
  removeImageWatermark: true,
  imageLoadingMode: 'auto',
  enableSegmentTap: true,
  answerReadingMode: 'detail',
  doubleTapAction: undefined,
  autoMarkReadOnOpen: true,
  autoRefreshOnLaunch: false,
  backgroundSyncEnabled: true,
  backgroundCacheArticles: true,
  articleRetentionDays: DEFAULT_ARTICLE_RETENTION_DAYS,
  performanceMode: false,
  eInkMode: false,
  volumeKeyScroll: false,
  enablePressFeedback: true,
  pressOpacity: 0.82,
  pressScale: 0.98,
  androidFeedbackType: resolveAndroidFeedbackType(undefined),
  androidPredictiveBackEnabled: true,
  enableHapticFeedback: true,
  unreadBadgeStyle: 'count',
  useNativeIOSBottomTabs: true,
  largeScreenLayoutMode: 'auto',
  largeScreenListRatio: DEFAULT_LARGE_SCREEN_LIST_RATIO,
  enableBrowseHistory: true,
  enableLocalFeedFilter: true,
  filterRegexPatterns: [],
  filterMode: 'collapse',
  filterShowReason: true,
  filterBlockSponsored: false,
  filterBlockEmptyBody: false,
  filterKeepStarred: true,
  homeFeedSort: 'random',
  rsshubInstanceUrl: 'https://rsshub.app',
};

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      ...DEFAULT_SETTINGS,
      updateSettings: (newSettings) =>
        set((state) => {
          const nextSettings = { ...state, ...newSettings };
          // 兜底：确保"我的"页面始终可见
          if (
            nextSettings.visibleTabs &&
            !nextSettings.visibleTabs.includes('profile')
          ) {
            nextSettings.visibleTabs = [...nextSettings.visibleTabs, 'profile'];
          }
          // 兜底：若 defaultTab 不在 visibleTabs 中，自动重置为第一个可见 Tab
          if (
            nextSettings.visibleTabs &&
            !nextSettings.visibleTabs.includes(nextSettings.defaultTab)
          ) {
            nextSettings.defaultTab = nextSettings.visibleTabs[0] || 'all';
          }
          // 兜底：非法 hex 颜色退回默认（null）
          nextSettings.primaryColor = sanitizeColor(nextSettings.primaryColor);
          if (!isValidReadingBackground(nextSettings.readingBackground)) {
            nextSettings.readingBackground = 'default';
          }
          if (!isValidTextContrast(nextSettings.textContrast)) {
            nextSettings.textContrast = 'standard';
          }
          if (!isValidSurfaceStyle(nextSettings.surfaceStyle)) {
            nextSettings.surfaceStyle = 'layered';
          }
          if (!isValidAnswerReadingMode(nextSettings.answerReadingMode)) {
            nextSettings.answerReadingMode = 'detail';
          }
          if (!isValidRichContentRenderer(nextSettings.richContentRenderer)) {
            nextSettings.richContentRenderer = 'native-v2';
          }
          if (typeof nextSettings.removeImageWatermark !== 'boolean') {
            nextSettings.removeImageWatermark = true;
          }
          if (nextSettings.imageLoadingMode !== 'manual') {
            nextSettings.imageLoadingMode = 'auto';
          }
          if (typeof nextSettings.enableSegmentTap !== 'boolean') {
            nextSettings.enableSegmentTap = true;
          }
          if (
            nextSettings.doubleTapAction !== undefined &&
            !isValidDoubleTapAction(nextSettings.doubleTapAction)
          ) {
            nextSettings.doubleTapAction = undefined;
          }
          if (typeof nextSettings.enablePressFeedback !== 'boolean') {
            nextSettings.enablePressFeedback = true;
          }
          nextSettings.performanceMode = nextSettings.performanceMode === true;
          nextSettings.eInkMode = nextSettings.eInkMode === true;
          nextSettings.volumeKeyScroll = nextSettings.volumeKeyScroll === true;
          nextSettings.androidFeedbackType = resolveAndroidFeedbackType(
            nextSettings.androidFeedbackType,
          );
          nextSettings.androidPredictiveBackEnabled =
            nextSettings.androidPredictiveBackEnabled !== false;
          nextSettings.largeScreenLayoutMode = normalizeLargeScreenLayoutMode(
            nextSettings.largeScreenLayoutMode,
          );
          nextSettings.largeScreenListRatio = normalizeLargeScreenListRatio(
            nextSettings.largeScreenListRatio,
          );
          if (!isValidUnreadBadgeStyle(nextSettings.unreadBadgeStyle)) {
            nextSettings.unreadBadgeStyle = 'count';
          }
          if (typeof nextSettings.useNativeIOSBottomTabs !== 'boolean') {
            nextSettings.useNativeIOSBottomTabs = true;
          }
          if (typeof nextSettings.autoMarkReadOnOpen !== 'boolean') {
            nextSettings.autoMarkReadOnOpen = true;
          }
          if (typeof nextSettings.autoRefreshOnLaunch !== 'boolean') {
            nextSettings.autoRefreshOnLaunch = false;
          }
          if (typeof nextSettings.backgroundSyncEnabled !== 'boolean') {
            nextSettings.backgroundSyncEnabled = true;
          }
          if (typeof nextSettings.backgroundCacheArticles !== 'boolean') {
            nextSettings.backgroundCacheArticles = true;
          }
          nextSettings.articleRetentionDays = normalizeArticleRetentionDays(
            nextSettings.articleRetentionDays,
          );
          nextSettings.visibleTabs = normalizeTabKeys(nextSettings.visibleTabs);
          if (!nextSettings.visibleTabs.includes(nextSettings.defaultTab)) {
            nextSettings.defaultTab = nextSettings.visibleTabs[0] || 'all';
          }
          // 兜底：过滤 union 字段写入非枚举值时退回默认
          if (typeof nextSettings.enableLocalFeedFilter !== 'boolean') {
            nextSettings.enableLocalFeedFilter = true;
          }
          if ('filterRegexPatterns' in newSettings) {
            const patterns = normalizeFeedRegexPatterns(
              newSettings.filterRegexPatterns,
            );
            const previousPatterns = state.filterRegexPatterns;
            // Feed memoization and the compiled-regex cache use array identity.
            nextSettings.filterRegexPatterns =
              patterns.length === previousPatterns.length &&
              patterns.every(
                (pattern, index) => pattern === previousPatterns[index],
              )
                ? previousPatterns
                : patterns;
          }
          if (!isValidFilterMode(nextSettings.filterMode)) {
            nextSettings.filterMode = 'collapse';
          }
          if (typeof nextSettings.filterShowReason !== 'boolean') {
            nextSettings.filterShowReason = true;
          }
          if (typeof nextSettings.filterBlockSponsored !== 'boolean') {
            nextSettings.filterBlockSponsored = false;
          }
          if (typeof nextSettings.filterBlockEmptyBody !== 'boolean') {
            nextSettings.filterBlockEmptyBody = false;
          }
          if (typeof nextSettings.filterKeepStarred !== 'boolean') {
            nextSettings.filterKeepStarred = true;
          }
          if (
            nextSettings.homeFeedSort !== 'time' &&
            nextSettings.homeFeedSort !== 'unreadFirst' &&
            nextSettings.homeFeedSort !== 'random'
          ) {
            nextSettings.homeFeedSort = 'random';
          }
          if (
            typeof nextSettings.rsshubInstanceUrl !== 'string' ||
            !/^https?:\/\//i.test(nextSettings.rsshubInstanceUrl.trim())
          ) {
            nextSettings.rsshubInstanceUrl = 'https://rsshub.app';
          } else {
            nextSettings.rsshubInstanceUrl = nextSettings.rsshubInstanceUrl
              .trim()
              .replace(/\/+$/, '');
          }
          return nextSettings;
        }),
      resetSettings: () => set(DEFAULT_SETTINGS),
    }),
    {
      name: 'zfeed-settings-storage',
      storage: createJSONStorage(() => settingsStorage),
      version: 29,
      onRehydrateStorage: () => () => useInitialSettingsReady.setState(true),
      migrate: (rawPersistedState: unknown, version: number) => {
        const persistedState =
          normalizePersistedSettingsState(rawPersistedState);
        // 清理历史脏数据：null 或非法 hex 都退回默认蓝
        const sanitized = sanitizeColor(persistedState?.primaryColor);
        persistedState.primaryColor = sanitized ?? colors.light.primary;

        // 升级到 v3 时兜底新增的按压反馈参数
        if (version < 3) {
          persistedState.pressOpacity = persistedState.pressOpacity ?? 0.82;
          persistedState.pressScale = persistedState.pressScale ?? 0.98;
        }

        // v25 keeps saved feedback styles and picks a device default if unset.
        persistedState.androidFeedbackType = resolveAndroidFeedbackType(
          persistedState.androidFeedbackType,
        );
        // v26 adds an opt-in mode independent of the saved feedback preference.
        persistedState.performanceMode =
          version >= 26 && persistedState.performanceMode === true;
        persistedState.eInkMode = persistedState.eInkMode === true;
        persistedState.volumeKeyScroll =
          persistedState.volumeKeyScroll === true;

        if (version < 5) {
          persistedState.enableBrowseHistory =
            persistedState.enableBrowseHistory ?? true;
        }

        // v27 迁移至 ZFeed RSS 导航、阅读与内容过滤结构
        persistedState.visibleTabs = normalizeTabKeys(
          persistedState.visibleTabs,
        );
        if (
          typeof persistedState.defaultTab !== 'string' ||
          !(persistedState.visibleTabs as string[]).includes(
            persistedState.defaultTab,
          )
        ) {
          persistedState.defaultTab =
            (persistedState.visibleTabs as TabKey[])[0] || 'all';
        }
        persistedState.autoMarkReadOnOpen =
          persistedState.autoMarkReadOnOpen !== false;
        persistedState.autoRefreshOnLaunch =
          persistedState.autoRefreshOnLaunch === true;
        persistedState.backgroundSyncEnabled =
          persistedState.backgroundSyncEnabled !== false;
        persistedState.backgroundCacheArticles =
          persistedState.backgroundCacheArticles !== false;
        persistedState.articleRetentionDays = normalizeArticleRetentionDays(
          persistedState.articleRetentionDays,
        );
        persistedState.filterMode = isValidFilterMode(persistedState.filterMode)
          ? persistedState.filterMode
          : 'collapse';
        persistedState.filterShowReason =
          persistedState.filterShowReason ?? true;
        persistedState.filterBlockSponsored =
          persistedState.filterBlockSponsored === true;
        persistedState.filterBlockEmptyBody =
          persistedState.filterBlockEmptyBody === true;
        persistedState.filterKeepStarred =
          persistedState.filterKeepStarred !== false;

        // v28：首页默认「推荐 + 未读」，并补齐排序偏好。
        if (version < 28) {
          const tabs = normalizeTabKeys(persistedState.visibleTabs);
          const nextTabs = tabs.filter(
            (tab) => tab === 'subscriptions' || tab === 'profile',
          );
          persistedState.visibleTabs = normalizeTabKeys([
            'recommend',
            'unread',
            ...nextTabs,
          ]);
          persistedState.defaultTab = 'recommend';
        }
        if (
          persistedState.homeFeedSort !== 'time' &&
          persistedState.homeFeedSort !== 'unreadFirst' &&
          persistedState.homeFeedSort !== 'random'
        ) {
          persistedState.homeFeedSort = 'random';
        }
        if (
          typeof persistedState.rsshubInstanceUrl !== 'string' ||
          !/^https?:\/\//i.test(String(persistedState.rsshubInstanceUrl).trim())
        ) {
          persistedState.rsshubInstanceUrl = 'https://rsshub.app';
        } else {
          persistedState.rsshubInstanceUrl = String(
            persistedState.rsshubInstanceUrl,
          )
            .trim()
            .replace(/\/+$/, '');
        }
        if (
          typeof persistedState.defaultTab !== 'string' ||
          !(persistedState.visibleTabs as string[]).includes(
            persistedState.defaultTab,
          )
        ) {
          persistedState.defaultTab =
            (persistedState.visibleTabs as TabKey[])[0] || 'recommend';
        }

        if (version < 9) {
          persistedState.enableHapticFeedback =
            persistedState.enableHapticFeedback ?? true;
        }

        if (version < 12) {
          persistedState.useNativeIOSBottomTabs =
            persistedState.useNativeIOSBottomTabs ?? true;
        }

        persistedState.readingBackground = isValidReadingBackground(
          persistedState.readingBackground,
        )
          ? persistedState.readingBackground
          : 'default';
        persistedState.textContrast = isValidTextContrast(
          persistedState.textContrast,
        )
          ? persistedState.textContrast
          : 'standard';
        persistedState.surfaceStyle = isValidSurfaceStyle(
          persistedState.surfaceStyle,
        )
          ? persistedState.surfaceStyle
          : 'layered';

        // v15 removes RNRH. Preserve WebView/native choices and migrate classic
        // or unset choices to tiqian-super-mini; keep legacy WebView preference.
        persistedState.richContentRenderer = isValidRichContentRenderer(
          persistedState.richContentRenderer,
        )
          ? persistedState.richContentRenderer
          : persistedState.useWebView === true
            ? 'webview'
            : 'native-v2';
        delete persistedState.useWebView;

        // v14 adds a visual-feedback switch without changing existing styles.
        persistedState.enablePressFeedback =
          typeof persistedState.enablePressFeedback === 'boolean'
            ? persistedState.enablePressFeedback
            : true;

        // v16 adds the destination mode; existing entries continue to detail.
        persistedState.answerReadingMode = isValidAnswerReadingMode(
          persistedState.answerReadingMode,
        )
          ? persistedState.answerReadingMode
          : 'detail';

        // v17 adds custom regex rules and enables filtering for unset choices.
        persistedState.enableLocalFeedFilter =
          typeof persistedState.enableLocalFeedFilter === 'boolean'
            ? persistedState.enableLocalFeedFilter
            : true;
        persistedState.filterRegexPatterns = normalizeFeedRegexPatterns(
          persistedState.filterRegexPatterns,
        );

        // v18 leaves missing or invalid double-tap actions unset for first-use setup.
        persistedState.doubleTapAction = isValidDoubleTapAction(
          persistedState.doubleTapAction,
        )
          ? persistedState.doubleTapAction
          : undefined;

        // v23 keeps the old switch's explicit choice, including off on tablets.
        const oldLayout = persistedState.enableLargeScreenLayout;
        if (version < 23 && typeof oldLayout === 'boolean') {
          persistedState.largeScreenLayoutMode = oldLayout ? 'dual' : 'single';
        } else {
          persistedState.largeScreenLayoutMode = normalizeLargeScreenLayoutMode(
            persistedState.largeScreenLayoutMode,
          );
        }
        delete persistedState.enableLargeScreenLayout;
        persistedState.largeScreenListRatio = normalizeLargeScreenListRatio(
          persistedState.largeScreenListRatio,
        );
        // v24 enables predictive back for existing installations.
        persistedState.androidPredictiveBackEnabled =
          persistedState.androidPredictiveBackEnabled !== false;
        // v21 adds unread badge styles; existing installs keep red counts.
        persistedState.unreadBadgeStyle = isValidUnreadBadgeStyle(
          persistedState.unreadBadgeStyle,
        )
          ? persistedState.unreadBadgeStyle
          : 'count';

        // v20 adds watermark removal, on by default as body images already were.
        persistedState.removeImageWatermark =
          typeof persistedState.removeImageWatermark === 'boolean'
            ? persistedState.removeImageWatermark
            : true;
        persistedState.imageLoadingMode =
          persistedState.imageLoadingMode === 'manual' ? 'manual' : 'auto';
        persistedState.enableSegmentTap =
          typeof persistedState.enableSegmentTap === 'boolean'
            ? persistedState.enableSegmentTap
            : true;

        return persistedState as unknown as SettingsState;
      },
    },
  ),
);
