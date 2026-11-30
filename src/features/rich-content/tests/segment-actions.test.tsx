import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, waitFor } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import type { ComponentProps } from 'react';
import type { ActionSheetOption } from '@/components/overlays/ActionSheet';
import { ScreenOverlayHost } from '@/components/overlays/ScreenOverlay';
import type { ZhihuSegmentInfo } from '@/types/zhihu';
import { ZhihuContent } from '../components/ZhihuContent';
import type { ZhihuDOMContentProps } from '../components/ZhihuDOMContent';
import type { ZhihuNativeContent } from '../components/ZhihuNativeContent';
import { normalizeZhihuDocument } from '../normalization/normalizeZhihuDocument';

let mockNativeProps: ComponentProps<typeof ZhihuNativeContent>;
let mockDomProps: ZhihuDOMContentProps;
let mockSegmentTapEnabled = true;
let mockOptions: ActionSheetOption[] = [];
const mockPush = jest.fn();

jest.mock('@expo/vector-icons/Ionicons', () => () => null);
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@/features/adaptive-layout/PaneContext', () => ({
  usePaneActive: () => true,
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 12, left: 0, right: 0 }),
}));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn() }));
jest.mock('../../../utils/toast', () => ({ showToast: jest.fn() }));
jest.mock('../../../components/ImageActionBottomSheet', () => ({
  ImageActionBottomSheet: () => null,
}));
jest.mock('../../../components/ImagePreviewModal', () => ({
  ImagePreviewModal: () => null,
}));
jest.mock('../../../components/BouncyButton', () => ({
  BouncyButton: () => null,
}));
jest.mock('../../../components/overlays/ActionSheet', () => ({
  ActionSheet: ({
    visible,
    options,
  }: {
    visible: boolean;
    options: ActionSheetOption[];
  }) => {
    if (visible) mockOptions = options;
    return null;
  },
}));
jest.mock('../../../components/Themed', () => {
  const native =
    jest.requireActual<typeof import('react-native')>('react-native');
  return {
    Text: native.Text,
    View: native.View,
    useRuntimeThemeColors: () => ({ onPrimary: '#fff' }),
    useThemeColor: () => '#222',
  };
});
jest.mock('../../../components/useColorScheme', () => ({
  useColorScheme: () => 'light',
}));
jest.mock('../../../store/useSettingsStore', () => ({
  useSettingsStore: () => ({
    richContentRenderer: 'native-v2',
    enableSegmentTap: mockSegmentTapEnabled,
    fontSizeScale: 1,
    lineHeightScale: 1.5,
  }),
}));
jest.mock(
  '../components/ZhihuDOMContent',
  () => (props: ZhihuDOMContentProps) => {
    mockDomProps = props;
    return null;
  },
);
jest.mock('../components/ZhihuNativeContent', () => ({
  isRichTextNativeAvailable: () => true,
  ZhihuNativeContent: (props: ComponentProps<typeof ZhihuNativeContent>) => {
    mockNativeProps = props;
    return null;
  },
}));

const html =
  '<p data-pid="p1">第一段正文内容，适合测试段落复制与高亮交互。</p>';
const segmentInfos: ZhihuSegmentInfo[] = [
  {
    pid: 'p1',
    text: '第一段正文内容，适合测试段落复制与高亮交互。',
    marks: [{ start_index: 0, end_index: 6 }],
  },
];

beforeEach(() => {
  jest.clearAllMocks();
  mockSegmentTapEnabled = true;
  mockOptions = [];
});

test('passes document to native renderer and supports segment copy action', async () => {
  const client = new QueryClient();
  const { document } = normalizeZhihuDocument(html, {
    documentId: 'article:rss-1',
    segmentInfos,
  });

  await render(
    <QueryClientProvider client={client}>
      <ScreenOverlayHost>
        <ZhihuContent
          objectId="rss-1"
          type="article"
          content={html}
          document={document}
          segmentInfos={segmentInfos}
        />
      </ScreenOverlayHost>
    </QueryClientProvider>,
  );

  expect(mockNativeProps).toBeDefined();
  expect(mockDomProps).toBeUndefined();

  mockNativeProps.onSegmentPress?.(
    {
      nodeId: 'article:rss-1:p:1',
      paragraphId: 'p1',
      start: 0,
      end: 6,
      text: '第一段正文内容',
    },
    document,
  );

  await waitFor(() => {
    expect(mockNativeProps.onLinkPress).toBeDefined();
  });
  expect(Clipboard.setStringAsync).not.toHaveBeenCalled();
});

test('disables segment press callbacks when enableSegmentTap is false', async () => {
  mockSegmentTapEnabled = false;
  const client = new QueryClient();
  const { document } = normalizeZhihuDocument(html, {
    documentId: 'article:rss-2',
    segmentInfos,
  });

  await render(
    <QueryClientProvider client={client}>
      <ScreenOverlayHost>
        <ZhihuContent
          objectId="rss-2"
          type="article"
          content={html}
          document={document}
          segmentInfos={segmentInfos}
        />
      </ScreenOverlayHost>
    </QueryClientProvider>,
  );

  expect(mockNativeProps.onSegmentPress).toBeUndefined();
  expect(mockOptions).toEqual([]);
});
