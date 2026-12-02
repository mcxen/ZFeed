import { act, fireEvent, render } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { type MeasureOnSuccessCallback, View } from 'react-native';
import { ENABLE_READING_PROGRESS } from '../src/constants/readingProgress';
import { useProgressStore } from '../src/store/useProgressStore';
import { useReadingQueueStore } from '../src/store/useReadingQueueStore';
import { useSourceStore } from '../src/store/useSourceStore';
import type { RssArticle } from '../src/types/rss';

let mockCapturedOnLayoutReady: (() => void) | undefined;
let mockCapturedScrollHandler:
  | ((event: { contentOffset: { y: number } }) => void)
  | undefined;
let mockScrollViewProps: {
  onLayout?: (event: unknown) => void;
  onContentSizeChange?: (width: number, height: number) => void;
} = {};
const mockScrollTo = jest.fn();
const mockGetArticleById = jest.fn();
const mockRecordArticleRead = jest.fn();
let mockFocused = true;

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));

jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///test/',
  getInfoAsync: jest.fn(async () => ({ exists: false })),
  readAsStringAsync: jest.fn(async () => null),
  writeAsStringAsync: jest.fn(async () => undefined),
}));

jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  useIsFocused: () => mockFocused,
  useLocalSearchParams: () => ({ id: 'art-1' }),
  useRouter: () => ({
    back: jest.fn(),
    push: jest.fn(),
    setParams: jest.fn(),
  }),
}));

jest.mock('@expo/vector-icons/Ionicons', () => 'Ionicons');

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

jest.mock('react-native-gesture-handler', () => {
  const chainable = (): Record<string, unknown> =>
    new Proxy(
      {},
      {
        get: () => () => chainable(),
      },
    );
  return {
    Gesture: {
      Tap: () => chainable(),
      Native: () => chainable(),
    },
    GestureDetector: ({ children }: { children: ReactNode }) => children,
    State: { ACTIVE: 4 },
  };
});

jest.mock('react-native-pager-view', () => 'PagerView');

jest.mock('react-native-reanimated', () => {
  const mockReact = require('react');
  const {
    ScrollView: mockScrollView,
    View: mockView,
  } = require('react-native');
  const AnimatedScrollView = mockReact.forwardRef(
    (props: Record<string, unknown>, ref: React.Ref<unknown>) => {
      mockScrollViewProps = props as typeof mockScrollViewProps;
      mockReact.useImperativeHandle(ref, () => ({ scrollTo: mockScrollTo }));
      return mockReact.createElement(mockScrollView, props);
    },
  );
  return {
    __esModule: true,
    default: { ScrollView: AnimatedScrollView, View: mockView },
    runOnJS:
      (fn: (...args: unknown[]) => unknown) =>
      (...args: unknown[]) =>
        fn(...args),
    useAnimatedScrollHandler: (handlers: {
      onScroll?: (event: { contentOffset: { y: number } }) => void;
    }) => {
      mockCapturedScrollHandler = handlers.onScroll;
      return handlers.onScroll;
    },
    useAnimatedStyle: (style: () => unknown) => style(),
    useSharedValue: (value: number) => ({ value }),
    withTiming: (value: number) => value,
  };
});

jest.mock('../src/features/rich-content', () => ({
  ZhihuContent: ({ onLayoutReady }: { onLayoutReady?: () => void }) => {
    mockCapturedOnLayoutReady = onLayoutReady;
    return null;
  },
}));

jest.mock('../src/components/DetailNavigationHeader', () => ({
  DetailNavigationHeader: () => null,
  useDetailNavigationHeight: () => 44,
}));

jest.mock('../src/components/ContentActionBar', () => ({
  CONTENT_ACTION_BAR_HEIGHT: 56,
  ContentActionBar: () => null,
}));

jest.mock('../src/components/ContentActionButton', () => ({
  ContentActionButton: () => null,
}));

jest.mock('../src/components/MoreActionsButton', () => ({
  MoreActionsButton: () => null,
}));

jest.mock('../src/components/ReadingScrollIndicator', () => ({
  ReadingScrollIndicator: () => null,
}));

jest.mock('../src/components/ShareMenu', () => ({
  ShareMenu: () => null,
}));

jest.mock('../src/components/BouncyButton', () => ({
  BouncyButton: jest.requireActual('react-native').Pressable,
}));

jest.mock('../src/components/Themed', () => ({
  Text: jest.requireActual('react-native').Text,
  View: jest.requireActual('react-native').View,
  useRuntimeThemeColors: () => ({
    background: '#ffffff',
    text: '#111111',
    textSecondary: '#666666',
    primary: '#0055aa',
    onPrimary: '#ffffff',
    divider: '#eeeeee',
    toastSurface: '#222222',
  }),
}));

jest.mock('../src/storage/rssRepository', () => ({
  rssRepository: {
    getArticleById: (...args: unknown[]) => mockGetArticleById(...args),
    recordArticleRead: (...args: unknown[]) => mockRecordArticleRead(...args),
  },
}));

jest.mock('../src/rss/service', () => ({
  toggleArticleReadState: jest.fn(async () => true),
  toggleArticleStarState: jest.fn(async () => true),
}));

import ArticleDetailScreen from '../src/app/article/[id]';

const sampleArticle: RssArticle = {
  id: 'art-1',
  accountId: 'local-default',
  feedId: 'feed-1',
  feedTitle: '测试订阅源',
  guid: 'guid-art-1',
  title: '长文章阅读进度测试',
  author: '作者',
  summary: '摘要',
  contentHtml: '<p>正文内容</p>',
  link: 'https://example.com/art-1',
  publishedAt: 1700000000000,
  fetchedAt: 1700000000000,
  categories: [],
  isRead: false,
  isStarred: false,
};

describe('ArticleDetailScreen reading progress', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockCapturedOnLayoutReady = undefined;
    mockCapturedScrollHandler = undefined;
    mockScrollViewProps = {};
    mockFocused = true;
    jest.spyOn(useProgressStore.persist, 'hasHydrated').mockReturnValue(true);
    useSourceStore.setState({ activeAccountId: 'local-default' });
    useReadingQueueStore.setState({ articleIds: [], currentId: null });
    useProgressStore.setState({ progress: {} });
    mockGetArticleById.mockResolvedValue(sampleArticle);
    mockRecordArticleRead.mockResolvedValue(undefined);
    jest
      .spyOn(View.prototype, 'measure')
      .mockImplementation((callback: unknown) => {
        (callback as MeasureOnSuccessCallback)(0, 0, 390, 4200, 0, 0);
      });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('enables reading progress persistence in production config', () => {
    expect(ENABLE_READING_PROGRESS).toBe(true);
    expect(useProgressStore.persist.getOptions().skipHydration).toBe(false);
  });

  it('waits for ZhihuContent onLayoutReady before restoring saved progress and shows notice', async () => {
    const contentKey = 'rss:local-default:art-1';
    useProgressStore.setState({
      progress: {
        [contentKey]: {
          offset: 1200,
          fraction: 0.35,
          scrollableDistance: 3400,
          updatedAt: 1000,
        },
      },
    });

    const screen = await render(<ArticleDetailScreen />);

    await act(async () => {
      mockScrollViewProps.onLayout?.({
        nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 800 } },
      });
      mockScrollViewProps.onContentSizeChange?.(390, 300);
      jest.advanceTimersByTime(300);
    });

    // Not ready yet: placeholder size must not trigger premature restore.
    expect(mockScrollTo).not.toHaveBeenCalled();

    await act(async () => {
      mockCapturedOnLayoutReady?.();
    });
    await act(async () => {
      jest.advanceTimersByTime(180);
    });

    expect(mockScrollTo).toHaveBeenCalledWith({ y: 1200, animated: false });
    expect(screen.getByText('已定位到上次阅读处')).toBeTruthy();

    await act(async () => {
      fireEvent.press(screen.getByLabelText('回到正文顶部'));
    });

    expect(mockScrollTo).toHaveBeenLastCalledWith({ y: 0, animated: true });
    expect(useProgressStore.getState().progress[contentKey]).toBeUndefined();
  });

  it('saves reading progress on scroll and immediately on unmount', async () => {
    const contentKey = 'rss:local-default:art-1';
    const screen = await render(<ArticleDetailScreen />);

    await act(async () => {
      mockScrollViewProps.onLayout?.({
        nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 800 } },
      });
      mockCapturedOnLayoutReady?.();
    });
    await act(async () => {
      jest.advanceTimersByTime(180);
    });

    await act(async () => {
      mockCapturedScrollHandler?.({ contentOffset: { y: 1450 } });
    });

    await screen.unmount();

    expect(useProgressStore.getState().progress[contentKey]).toEqual(
      expect.objectContaining({
        offset: 1450,
        scrollableDistance: 3400,
      }),
    );
  });
});
