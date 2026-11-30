import {
  type Href,
  isActionHandled,
  type StackNavigationState,
} from 'expo-router';
import { PaneStackRouter } from '../src/features/adaptive-layout/PaneStackRouter';
import { resolvePaneDetailHref } from '../src/features/adaptive-layout/selection';

type TestState = StackNavigationState<
  Record<string, Record<string, unknown> | undefined>
>;

const names = [
  '(tabs)',
  'feed/[id]',
  'starred',
  'article/[id]',
  'sources/index',
];
const config = { routeNames: names, routeGetIdList: {} };
const router = PaneStackRouter({ initialRouteName: '(tabs)' });
const home = { key: 'home', name: '(tabs)' };
const article = {
  key: 'article-a',
  name: 'article/[id]',
  params: { id: 'a', title: 'old' },
};
const relatedArticle = {
  key: 'article-related',
  name: 'article/[id]',
  params: { id: 'related', source: 'inline' },
};
const feed = { key: 'feed-f', name: 'feed/[id]', params: { id: 'f' } };

function state(
  routes: TestState['routes'],
  index = routes.length - 1,
): TestState {
  return {
    stale: false,
    type: 'stack',
    key: 'root',
    routeKeySeq: 30,
    routeNames: names,
    routes,
    index,
  };
}

function selection(id: string, source = 'home') {
  return {
    type: 'PUSH' as const,
    target: 'root',
    payload: {
      name: 'article/[id]',
      params: { id },
      paneSelectionSource: source,
    },
  };
}

test('known root detail URLs preserve params and dynamic IDs without resolving unrelated links', () => {
  expect(resolvePaneDetailHref('/article/a?feedId=f&tag=x&tag=y')).toEqual({
    name: 'article/[id]',
    params: { id: 'a', feedId: 'f', tag: ['x', 'y'] },
  });
  expect(
    resolvePaneDetailHref({
      pathname: '/article/[id]',
      params: { id: 42, readingMode: 'detail', feedId: 'f' },
    }),
  ).toEqual({
    name: 'article/[id]',
    params: { id: '42', readingMode: 'detail', feedId: 'f' },
  });
  expect(resolvePaneDetailHref('/article/a%20b')).toEqual({
    name: 'article/[id]',
    params: { id: 'a b' },
  });
  expect(resolvePaneDetailHref('/settings/appearance')).toEqual({
    name: 'settings/appearance',
    params: {},
  });
  for (const href of [
    '../article/a',
    'https://example.invalid/article/a',
    '//example.invalid/article/a',
    '/feed/a',
    '/starred',
    '/settings',
    '/settings/unknown',
    '/article/%zz',
    '/article/a/b',
    '/article/a#heading',
    '/article/..',
  ]) {
    expect(resolvePaneDetailHref(href as Href)).toBeNull();
  }
});

test('a first selection opens normally; same-list reselection replaces the detail branch and browser entry', () => {
  const first = router.getStateForAction(state([home]), selection('a'), config);
  expect(isActionHandled(first)).toBe(true);
  if (!isActionHandled(first)) throw new Error('selection unhandled');
  expect(first.state.routes).toHaveLength(2);
  expect(first.browserHistory).toEqual({ type: 'push' });
  const replaced = router.getStateForAction(
    state([home, article]),
    selection('b'),
    config,
  );
  if (!isActionHandled(replaced)) throw new Error('selection unhandled');
  expect(
    replaced.state.routes.map((route) =>
      route.params && 'id' in route.params ? route.params.id : undefined,
    ),
  ).toEqual([undefined, 'b']);
  expect(replaced.state.routes[0]).toBe(home);
  expect(replaced.state.routes[1].key).not.toBe(article.key);
  expect(replaced.state.routeKeySeq).toBeGreaterThan(30);
  expect(replaced.browserHistory).toEqual({ type: 'replace' });
  const closed = router.getStateForAction(
    replaced.state,
    { type: 'GO_BACK' },
    config,
  );
  if (!isActionHandled(closed)) throw new Error('back unhandled');
  expect(closed.state.routes).toEqual([home]);
});

test('reselection reuses matching detail keys and removes nested details while retaining preloads', () => {
  const preload = {
    key: 'preloaded-article',
    name: 'article/[id]',
    params: { id: 'future' },
    isPreloaded: true as const,
  };
  const previous = state([home, article, relatedArticle, preload], 2);
  const selected = router.getStateForAction(previous, selection('a'), config);
  if (!isActionHandled(selected)) throw new Error('selection unhandled');
  expect(selected.state.routes.map((route) => route.key)).toEqual([
    'home',
    'article-a',
    'preloaded-article',
  ]);
  expect(selected.state.routes[2]).toBe(preload);
  expect(selected.state.index).toBe(1);
  expect(selected.state.routeKeySeq).toBe(30);
  expect(selected.affectedRouteKey).toBe('article-a');
  expect(selected.state.routes[1].params).toEqual({ id: 'a' });
  expect(selected.browserHistory).toEqual({
    type: 'pop',
    count: 1,
    target: { navigatorKey: 'root', routeKey: 'article-a' },
  });
  expect(previous.routes.map((route) => route.key)).toEqual([
    'home',
    'article-a',
    'article-related',
    'preloaded-article',
  ]);
});

test('a new selection retains preloads and earlier list history but cannot trim across another list or full-screen route', () => {
  const selected = router.getStateForAction(
    state([
      home,
      article,
      feed,
      { ...article, key: 'article-old', params: { id: 'old' } },
    ]),
    selection('new', 'feed-f'),
    config,
  );
  if (!isActionHandled(selected)) throw new Error('selection unhandled');
  expect(selected.state.routes.slice(0, 3)).toEqual([home, article, feed]);
  expect(selected.state.routes[3].params).toEqual({ id: 'new' });
  const preload = {
    key: 'preload',
    name: 'feed/[id]',
    params: { id: 'future' },
    isPreloaded: true as const,
  };
  const withPreload = router.getStateForAction(
    state([home, article, relatedArticle, preload], 2),
    selection('new'),
    config,
  );
  if (!isActionHandled(withPreload)) throw new Error('selection unhandled');
  expect(withPreload.state.index).toBe(1);
  expect(withPreload.state.routes[2]).toBe(preload);
  expect(withPreload.state.routes[1].params).toEqual({ id: 'new' });
  for (const routes of [
    [home, article, feed],
    [home, article, { key: 'sources', name: 'sources/index' }],
  ]) {
    const invalid = router.getStateForAction(
      state(routes),
      selection('new'),
      config,
    );
    if (!isActionHandled(invalid)) throw new Error('selection unhandled');
    expect(invalid.state.routes.slice(0, routes.length)).toEqual(routes);
    expect(invalid.state.routes).toHaveLength(routes.length + 1);
  }
});

test('unmarked detail links, parameter updates and nested detail backs keep normal stack behavior', () => {
  const previous = state([home, article]);
  const linkedArticle = router.getStateForAction(
    previous,
    {
      type: 'PUSH',
      payload: { name: 'article/[id]', params: { id: 'linked' } },
    },
    config,
  );
  if (!isActionHandled(linkedArticle)) throw new Error('push unhandled');
  expect(linkedArticle.state.routes).toHaveLength(3);
  expect(linkedArticle.state.routes[1]).toBe(article);
  const back = router.getStateForAction(
    linkedArticle.state,
    { type: 'GO_BACK' },
    config,
  );
  if (!isActionHandled(back)) throw new Error('back unhandled');
  expect(back.state.routes).toEqual(previous.routes);
  const updated = router.getStateForAction(
    previous,
    {
      type: 'SET_PARAMS',
      source: article.key,
      payload: { params: { id: 'switched' } },
    },
    config,
  );
  if (!isActionHandled(updated)) throw new Error('params unhandled');
  expect(updated.state.routes[1].key).toBe(article.key);
  expect(updated.state.routes[1].params).toMatchObject({ id: 'switched' });
});

test.each([
  {
    name: 'article/[id]',
    old: { source: 'feed-a' },
    next: { source: 'feed-b' },
  },
  { name: 'article/[id]', old: { source: 'daily' }, next: {} },
  { name: 'article/[id]', old: {}, next: { source: 'inline' } },
])(
  'equal numeric IDs do not reuse state across $name content identities',
  ({ name, old, next }) => {
    const previous = state([
      home,
      { key: 'old-detail', name, params: { id: '42', ...old } },
    ]);
    const action = {
      type: 'PUSH' as const,
      target: 'root',
      payload: {
        name,
        params: { id: '42', ...next },
        paneSelectionSource: 'home',
      },
    };
    const result = router.getStateForAction(previous, action, config);
    if (!isActionHandled(result)) throw new Error('selection unhandled');
    expect(result.state.routes).toHaveLength(2);
    expect(result.state.routes[1].key).not.toBe('old-detail');
    expect(result.state.routes[1].params).toEqual({ id: '42', ...next });
  },
);
