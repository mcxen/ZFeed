import { fireEvent, render, waitFor } from '@testing-library/react-native';
import SearchScreen from '../src/app/search';
import { rssRepository } from '../src/storage/rssRepository';
import { useSearchStore } from '../src/store/useSearchStore';

jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  useRouter: () => ({ push: jest.fn() }),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock(
  '@expo/vector-icons/Ionicons',
  () => jest.requireActual('react-native').View,
);
jest.mock('../src/components/BouncyButton', () => ({
  BouncyButton: jest.requireActual('react-native').Pressable,
}));
jest.mock('../src/components/RssArticleCard', () => ({
  RssArticleCard: ({
    article,
    onPress,
  }: {
    article: { title: string };
    onPress?: (item: { title: string }) => void;
  }) => {
    const { Pressable, Text } = jest.requireActual('react-native');
    return (
      <Pressable onPress={() => onPress?.(article)}>
        <Text>{article.title}</Text>
      </Pressable>
    );
  },
}));
jest.mock('../src/components/Themed', () => ({
  Text: jest.requireActual('react-native').Text,
  useThemeColor: () => '#0084ff',
  useRuntimeThemeColors: () => ({
    primary: '#0084ff',
    onPrimary: '#ffffff',
    text: '#111111',
    textSecondary: '#666666',
    textTertiary: '#999999',
    background: '#ffffff',
    backgroundSecondary: '#f5f5f5',
    border: '#dddddd',
    divider: '#eeeeee',
  }),
}));
jest.mock('../src/storage/rssRepository', () => ({
  rssRepository: {
    queryArticles: jest.fn(async () => []),
  },
}));
jest.mock('../src/store/useSourceStore', () => ({
  useSourceStore: (selector: (s: { activeAccountId: string }) => unknown) =>
    selector({ activeAccountId: 'local-default' }),
}));
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));

beforeEach(() => {
  jest.clearAllMocks();
  useSearchStore.getState().clearHistory();
});

test('queries offline SQLite articles and updates search history across scopes', async () => {
  jest.mocked(rssRepository.queryArticles).mockResolvedValue([
    {
      accountId: 'local-default',
      id: 'art-1',
      feedId: 'feed-1',
      feedTitle: 'Hacker News',
      guid: 'g1',
      title: 'ZFeed Offline RSS Search',
      link: 'https://example.com/1',
      summary: 'Offline full-text query test',
      contentHtml: '<p>Offline full-text query test</p>',
      publishedAt: Date.now(),
      fetchedAt: Date.now(),
      isRead: false,
      isStarred: false,
      categories: [],
    },
  ]);

  const host = await render(<SearchScreen />);
  const input = host.getByLabelText('搜索订阅文章');

  await fireEvent.changeText(input, 'Offline');
  await fireEvent(input, 'submitEditing');

  await waitFor(() => {
    expect(rssRepository.queryArticles).toHaveBeenCalledWith({
      accountId: 'local-default',
      filter: 'all',
      searchQuery: 'Offline',
      limit: 100,
    });
  });

  expect(await host.findByText('ZFeed Offline RSS Search')).toBeTruthy();
  expect(useSearchStore.getState().history).toEqual(['Offline']);

  await fireEvent.press(host.getByText('仅未读'));
  await waitFor(() => {
    expect(rssRepository.queryArticles).toHaveBeenLastCalledWith({
      accountId: 'local-default',
      filter: 'unread',
      searchQuery: 'Offline',
      limit: 100,
    });
  });
});
