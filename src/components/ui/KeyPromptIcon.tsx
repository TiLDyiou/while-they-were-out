export type KeyIconName =
  | 'w'
  | 'a'
  | 's'
  | 'd'
  | 'e'
  | 'f'
  | 'r'
  | 'u'
  | 'h'
  | 'shift'
  | 'space'
  | 'escape'
  | 'tap'
  | 'swipe';

const ICON_PATHS: Record<KeyIconName, string> = {
  w: '/ui/keys/keyboard_w.png',
  a: '/ui/keys/keyboard_a.png',
  s: '/ui/keys/keyboard_s.png',
  d: '/ui/keys/keyboard_d.png',
  e: '/ui/keys/keyboard_e.png',
  f: '/ui/keys/keyboard_f.png',
  r: '/ui/keys/keyboard_r.png',
  u: '/ui/keys/keyboard_u.png',
  h: '/ui/keys/keyboard_h.png',
  shift: '/ui/keys/keyboard_shift.png',
  space: '/ui/keys/keyboard_space.png',
  escape: '/ui/keys/keyboard_escape.png',
  tap: '/ui/keys/touch_tap.png',
  swipe: '/ui/keys/touch_swipe_move.png',
};

export function KeyPromptIcon({
  name,
  className = '',
  alt,
}: {
  name: KeyIconName;
  className?: string;
  alt?: string;
}) {
  const wide = name === 'space' || name === 'shift';
  return (
    <img
      src={ICON_PATHS[name]}
      alt={alt ?? name.toUpperCase()}
      draggable={false}
      className={`inline-block shrink-0 align-middle object-contain select-none ${
        wide ? 'h-5 w-auto' : 'h-5 w-5'
      } ${className}`}
    />
  );
}

export function UiCheckboxIcon({
  checked,
  className = '',
}: {
  checked: boolean;
  className?: string;
}) {
  return (
    <img
      src={
        checked
          ? '/ui/adventure/checkbox_brown_checked.png'
          : '/ui/adventure/checkbox_brown_empty.png'
      }
      alt={checked ? 'Đã xong' : 'Chưa xong'}
      draggable={false}
      className={`inline-block h-4 w-4 shrink-0 align-middle object-contain select-none ${className}`}
    />
  );
}
