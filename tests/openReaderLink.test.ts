import { openBrowserAsync } from 'expo-web-browser';
import { Linking, Platform } from 'react-native';
import { openReaderLink } from '../src/utils/openReaderLink';
import { showToast } from '../src/utils/toast';

jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));
jest.mock('../src/utils/toast', () => ({ showToast: jest.fn() }));
const browser = jest.mocked(openBrowserAsync);
const url = 'https://example.com/article';

afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

test.each(['ios', 'android'] as const)(
  'opens inline by default on %s and preserves explicit external opening',
  async (os) => {
    jest.replaceProperty(Platform, 'OS', os);
    browser.mockResolvedValue({ type: 'cancel' } as never);
    const external = jest
      .spyOn(Linking, 'openURL')
      .mockResolvedValue(undefined);
    await openReaderLink(url);
    expect(browser).toHaveBeenCalledWith(url);
    expect(external).not.toHaveBeenCalled();
    await openReaderLink(url, 'external');
    expect(external).toHaveBeenCalledWith(url);
  },
);

test('uses the system handler on web and rejects unsafe or credentialed URLs', async () => {
  jest.replaceProperty(Platform, 'OS', 'web');
  const external = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  await openReaderLink(url);
  await openReaderLink('javascript:bad()');
  await openReaderLink('https://user:secret@example.com');
  expect(external).toHaveBeenCalledTimes(1);
  expect(external).toHaveBeenCalledWith(url);
  expect(browser).not.toHaveBeenCalled();
  expect(showToast).toHaveBeenCalledTimes(2);
});

test('coalesces double taps and reports inline errors without opening externally', async () => {
  jest.replaceProperty(Platform, 'OS', 'ios');
  const external = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  let reject!: (reason: Error) => void;
  browser.mockReturnValueOnce(
    new Promise((_, fail) => {
      reject = fail;
    }),
  );
  const opening = openReaderLink(url);
  await openReaderLink(url);
  expect(browser).toHaveBeenCalledTimes(1);
  reject(new Error('presentation error'));
  await opening;
  expect(showToast).toHaveBeenCalledWith(expect.stringContaining('系统浏览器'));
  expect(external).not.toHaveBeenCalled();
  browser.mockResolvedValueOnce({ type: 'cancel' } as never);
  await openReaderLink(url);
  expect(browser).toHaveBeenCalledTimes(2);
});
