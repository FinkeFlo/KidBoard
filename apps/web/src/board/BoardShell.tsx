import { useBurnInShift } from "../burnin/useBurnInShift";

/** `data-testid` of the `<main>` landmark: the board (`ready`) or its skeleton (`loading`). */
const TEST_ID = { ready: "board-ready", loading: "board-loading" } as const;
/**
 * `data-testid` of the burn-in wrapper. The skeleton's has its own, so a test waiting for
 * the board's wrapper (`burn-in-shift`) never finds the skeleton's during the load.
 */
const SHIFT_TEST_ID = {
  ready: "burn-in-shift",
  loading: "burn-in-shift-loading",
} as const;

export interface BoardShellProps {
  /**
   * The loading skeleton: the landmark is `aria-busy`, and nothing on it moves (no
   * transition on the burn-in shift).
   */
  loading?: boolean;
  /**
   * Positioned content that belongs to the reserved bottom strip (the status banner, the
   * loading line); it sits outside the shifted wrapper, so it is not shifted.
   */
  bottom?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * The one frame geometry of the board and of its loading skeleton: the `<main>` landmark
 * with the gutter and the reserved bottom strip, and the burn-in wrapper that drifts by the
 * current orbit position. Both screens render it, so the skeleton is replaced by the board
 * without a jump, at every burn-in position (a static skeleton would sit one amplitude off
 * the board at all of them).
 */
export function BoardShell({
  loading = false,
  bottom,
  children,
}: BoardShellProps): React.JSX.Element {
  const { x, y } = useBurnInShift();
  return (
    <main
      data-testid={loading ? TEST_ID.loading : TEST_ID.ready}
      aria-busy={loading ? "true" : undefined}
      // The gutter gives `burn-in` back to the inner wrapper as padding, so the shifted
      // wrapper (at most `burn-in` either way) stays inside the original gutter. The bottom
      // strip (`touch`, reserved for the fullscreen control under the rail and the status
      // banner) gets `burn-in` on top, so even shifted down the wrapper ends above it.
      className="bg-surface text-text h-full p-[calc(var(--spacing-gutter)-var(--spacing-burn-in))] pb-[calc(var(--spacing-touch)+var(--spacing-burn-in))]"
    >
      <div
        data-testid={loading ? SHIFT_TEST_ID.loading : SHIFT_TEST_ID.ready}
        data-burn-in-x={x}
        data-burn-in-y={y}
        // Burn-in protection (T-22): `<main>` stays put, only this wrapper drifts.
        style={{
          transform: `translate(calc(var(--spacing-burn-in) * ${String(x)}), calc(var(--spacing-burn-in) * ${String(y)}))`,
        }}
        className={`gap-gutter px-burn-in pt-burn-in flex h-full ${
          loading
            ? ""
            : "transition-transform duration-(--duration-slow) ease-in-out motion-reduce:transition-none"
        }`}
      >
        {children}
      </div>
      {bottom}
    </main>
  );
}
