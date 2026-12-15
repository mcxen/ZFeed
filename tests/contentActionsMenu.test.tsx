import { render } from '@testing-library/react-native';
import { openBrowserAsync } from 'expo-web-browser';
import { Linking, Platform } from 'react-native';
import type { ActionSheetOption } from '../src/components/overlays/ActionSheet';
import { ShareMenu } from '../src/components/ShareMenu';
import { copyToClipboard } from '../src/utils/clipboard';

jest.mock('expo-web-browser', () => ({
  openBrowserAsync: jest.fn(async () => ({ type: 'cancel' })),
}));

let capturedOptions: ActionSheetOption[] = [];
const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
}));
jest.mock('../src/store/useSourceStore', () => ({
  useSourceStore: (selector: (state: { sessionVersion: number }) => unknown) =>
    selector({ sessionVersion: 7 }),
}));
jest.mock('../src/utils/clipboard', () => ({
  copyToClipboard: jest.fn(async () => true),
}));
jest.mock('../src/utils/toast', () => ({ showToast: jest.fn() }));
jest.mock('../src/components/overlays/ActionSheet', () => ({
  ActionSheet: ({
    visible,
    options,
  }: {
    visible: boolean;
    options: ActionSheetOption[];
  }) => {
    if (visible) capturedOptions = options;
    return null;
  },
}));

beforeEach(() => {
  jest.clearAllMocks();
  capturedOptions = [];
});

afterEach(() => jest.restoreAllMocks());

test('builds ZFeed RSS article actions including star, read, export, browser open and copy', async () => {
  const onToggleStar = jest.fn();
  const onToggleRead = jest.fn();
  jest.replaceProperty(Platform, 'OS', 'ios');
  const openSpy = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);

  await render(
    <ShareMenu
      visible
      onClose={jest.fn()}
      type="article"
      data={{
        id: 'art_123',
        title: 'ZFeed 测试文章',
        author: 'Alice',
        feedTitle: 'TechFeed',
        url: 'https://example.com/post/123',
        isStarred: false,
        isRead: true,
      }}
      onToggleStar={onToggleStar}
      onToggleRead={onToggleRead}
    />,
  );

  const byKey = new Map(capturedOptions.map((item) => [item.key, item]));
  expect(byKey.get('toggle-star')?.label).toBe('添加星标收藏');
  expect(byKey.get('toggle-read')?.label).toBe('标记为未读');

  byKey.get('toggle-star')?.onPress();
  byKey.get('toggle-read')?.onPress();
  expect(onToggleStar).toHaveBeenCalledTimes(1);
  expect(onToggleRead).toHaveBeenCalledTimes(1);

  byKey.get('export-content')?.onPress();
  expect(mockPush).toHaveBeenCalledWith(
    '/export-content?type=article&id=art_123&session=7',
  );

  await byKey.get('open-in-reader')?.onPress();
  expect(openBrowserAsync).toHaveBeenCalledWith('https://example.com/post/123');
  expect(openSpy).not.toHaveBeenCalled();

  await byKey.get('open-external')?.onPress();
  expect(openSpy).toHaveBeenCalledWith('https://example.com/post/123');

  await byKey.get('copy-link')?.onPress();
  expect(copyToClipboard).toHaveBeenCalledWith('https://example.com/post/123');
});
