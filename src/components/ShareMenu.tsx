import { ActionSheet } from '@/components/overlays/ActionSheet';
import { useContentActions } from '@/hooks/useContentActions';
import type {
  ContentShareData,
  ContentShareType,
} from '@/utils/contentActions';

export type ShareContentType = ContentShareType;

interface ShareMenuProps {
  visible: boolean;
  onClose: () => void;
  type: ShareContentType;
  data: ContentShareData;
  actionContextKey?: string;
  onToggleStar?: () => void;
  onToggleRead?: () => void;
}

export function ShareMenu({
  visible,
  onClose,
  type,
  data,
  actionContextKey,
  onToggleStar,
  onToggleRead,
}: ShareMenuProps) {
  const { actions, actionContextKey: resolvedContextKey } = useContentActions({
    type,
    data,
    actionContextKey,
    onToggleStar,
    onToggleRead,
  });

  return (
    <ActionSheet
      visible={visible}
      onClose={onClose}
      title={data.title?.trim() || '文章操作'}
      subtitle={data.feedTitle?.trim() || data.author?.trim() || undefined}
      actionContextKey={resolvedContextKey}
      options={actions}
    />
  );
}
