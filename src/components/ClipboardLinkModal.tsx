import { AppDialog } from '@/components/overlays/AppDialog';
import { Text, View } from '@/components/Themed';

interface ClipboardLinkModalProps {
  visible: boolean;
  url: string | null;
  onDismiss: () => void;
  onConfirm: () => void;
}

export function ClipboardLinkModal({
  visible,
  url,
  onDismiss,
  onConfirm,
}: ClipboardLinkModalProps) {
  return (
    <AppDialog
      visible={visible}
      onClose={onDismiss}
      title="检测到剪贴板订阅链接"
      message="是否前往订阅管理识别并添加该 RSS 订阅源？"
      icon="logo-rss"
      actions={[
        { label: '忽略', variant: 'secondary', onPress: onDismiss },
        { label: '立即订阅', variant: 'primary', onPress: onConfirm },
      ]}
    >
      {url ? (
        <View className="bg-transparent mt-1">
          <Text
            type="secondary"
            className="text-xs leading-4"
            numberOfLines={3}
          >
            {url}
          </Text>
        </View>
      ) : null}
    </AppDialog>
  );
}
