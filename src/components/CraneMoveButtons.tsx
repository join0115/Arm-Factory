"use client";

import type { Dir } from "@/lib/crane/input";

type Hold = { dir: Dir; depth: Dir };

const BUTTONS: { label: string; aria: string; b: Hold }[] = [
  { label: "◀ 왼쪽", aria: "왼쪽으로 이동 (누르고 있기)", b: { dir: -1, depth: 0 } },
  { label: "▲ 안쪽", aria: "안쪽으로 이동 (누르고 있기)", b: { dir: 0, depth: -1 } },
  { label: "▼ 앞쪽", aria: "앞쪽으로 이동 (누르고 있기)", b: { dir: 0, depth: 1 } },
  { label: "오른쪽 ▶", aria: "오른쪽으로 이동 (누르고 있기)", b: { dir: 1, depth: 0 } },
];

const STOP: Hold = { dir: 0, depth: 0 };

/** 크레인 이동 버튼 4개 (누르고 있는 동안 이동) — /crane·/line 공용 */
export default function CraneMoveButtons({
  held,
  hold,
  disabled,
  pressedClass,
}: {
  held: Hold;
  hold: (b: Hold) => void;
  disabled: boolean;
  pressedClass: string;
}) {
  return (
    <>
      {BUTTONS.map(({ label, aria, b }) => (
        <button
          key={label}
          className={held.dir === b.dir && held.depth === b.depth ? pressedClass : undefined}
          disabled={disabled}
          aria-label={aria}
          onPointerDown={() => hold(b)}
          onPointerUp={() => hold(STOP)}
          onPointerLeave={() => hold(STOP)}
          onPointerCancel={() => hold(STOP)}
          onContextMenu={(e) => e.preventDefault()}
        >
          {label}
        </button>
      ))}
    </>
  );
}
