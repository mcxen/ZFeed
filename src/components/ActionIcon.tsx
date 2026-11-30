import Ionicons from '@expo/vector-icons/Ionicons';

export type ActionIconName =
  | keyof typeof Ionicons.glyphMap
  | 'comment-bubble'
  | 'vote-up'
  | 'vote-up-active';

/** Shared named icons for settings and action menus. */
export function ActionIcon({
  name,
  size,
  color,
}: {
  name: ActionIconName;
  size: number;
  color: string;
}) {
  if (name === 'comment-bubble') {
    return <Ionicons name="chatbubble-outline" size={size} color={color} />;
  }
  if (name === 'vote-up') {
    return <Ionicons name="caret-up-outline" size={size} color={color} />;
  }
  if (name === 'vote-up-active') {
    return <Ionicons name="caret-up" size={size} color={color} />;
  }
  return <Ionicons name={name} size={size} color={color} />;
}
