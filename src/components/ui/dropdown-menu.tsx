import * as React from "react";
import * as DropdownMenuPrimitive from "@radix-ui/react-dropdown-menu";
import { Check, ChevronRight, Circle } from "lucide-react";

import { cn } from "@/lib/utils"
import { EdgeSampleSlivers } from "@/components/shared/EdgeSampleSlivers";
import { OVERLAY_SCRIM, scrimCutout } from "@/lib/overlay-scrim";
import { useBackgroundContext } from "@/contexts/BackgroundContext";

/**
 * Set inside a `native` menu, so its submenus wear the same glass without
 * each call site saying so. Null everywhere else.
 */
const NativeMenuContext = React.createContext<"light" | "dark" | null>(null);

const DropdownMenu = DropdownMenuPrimitive.Root;

/**
 * A covering menu grows out of the control that opened it and takes its
 * place, as the system's does: the control is gone while the menu is up, and
 * the menu's first frame is the control's own outline.
 *
 * The control is the trigger, or the nearest ancestor marked
 * `data-menu-source` when the trigger is one button of a larger plate (⋯ in
 * the header's capsule: the whole capsule becomes the menu). A marked source
 * is taken whole, glass and all; a bare trigger is a heading, and the menu
 * starts from its words, inside its padding.
 *
 * Everything the stylesheet needs is handed over as custom properties on the
 * menu: how small it starts (`--mn-sx0`, `--mn-sy0`), the corner rounding that
 * makes that first frame the control's shape (`--mn-r0x`, `--mn-r0y`), the
 * control's own tint (`--mn-fill0`), and how far the control's edge sits
 * outside the trigger's (`--mn-cover-top`, `--mn-cover-start`, `--mn-cover-end`).
 *
 * A heading is words, not a control: it has no glass of its own to become
 * the menu, and morphing out of its text box drew a bare, over-saturated
 * patch of backdrop where the words had been, then squeezed the corners as the
 * menu grew — "clipped at the top" and "a bit glitchy" (Rob, 2026-12-03). So
 * the menu says which it grew from, `data-morph="control"` or `"words"`, and
 * index.css gives words a plain fade-and-settle instead of the morph. The
 * close is played on a copy of the menu, which carries the same mark.
 *
 * Returns the control, marked hidden; the caller unmarks it when the menu
 * has gone.
 */
function beginMorph(content: HTMLElement): HTMLElement | null {
  const trigger = document.getElementById(content.getAttribute('aria-labelledby') ?? '');
  if (!trigger) return null;
  const marked = trigger.closest<HTMLElement>('[data-menu-source]');
  const source = marked ?? trigger;
  content.setAttribute('data-morph', marked ? 'control' : 'words');
  const box = source.getBoundingClientRect();
  const style = getComputedStyle(source);
  const px = (v: string) => parseFloat(v) || 0;
  let width = box.width;
  let height = box.height;
  if (!marked) {
    width -= px(style.paddingLeft) + px(style.paddingRight);
    height -= px(style.paddingTop) + px(style.paddingBottom);
  }
  const menuWidth = content.offsetWidth;
  const menuHeight = content.offsetHeight;
  // jsdom, or a menu not laid out yet: leave the stylesheet's defaults.
  if (width > 0 && height > 0 && menuWidth > 0 && menuHeight > 0) {
    const sx = Math.min(1, width / menuWidth);
    const sy = Math.min(1, height / menuHeight);
    // The rounding that, once squeezed to the control's size, is the
    // control's own: a capsule's half-height, a heading's gentle corner.
    const radius = marked ? Math.min(px(style.borderTopLeftRadius), width / 2, height / 2) : Math.min(12, height / 2);
    content.style.setProperty('--mn-sx0', sx.toFixed(4));
    content.style.setProperty('--mn-sy0', sy.toFixed(4));
    content.style.setProperty('--mn-r0x', `${(radius / sx).toFixed(2)}px`);
    content.style.setProperty('--mn-r0y', `${(radius / sy).toFixed(2)}px`);
    const tint = marked ? style.backgroundColor : '';
    content.style.setProperty('--mn-fill0', tint && tint !== 'rgba(0, 0, 0, 0)' ? tint : 'transparent');
    if (marked) {
      // The trigger at rest. This runs in the middle of the press that opened
      // the menu, and a pressed button is drawn slightly smaller: its painted
      // box is two thirds of a point inside the one Radix will place the menu
      // against once the press has let go. The layout size about the painted
      // centre is the box without the squeeze.
      const painted = trigger.getBoundingClientRect();
      const cx = painted.left + painted.width / 2;
      const cy = painted.top + painted.height / 2;
      const t = { left: cx - trigger.offsetWidth / 2, right: cx + trigger.offsetWidth / 2, top: cy - trigger.offsetHeight / 2 };
      content.style.setProperty('--mn-cover-top', `${(t.top - box.top).toFixed(2)}px`);
      content.style.setProperty('--mn-cover-end', `${(box.right - t.right).toFixed(2)}px`);
      content.style.setProperty('--mn-cover-start', `${(t.left - box.left).toFixed(2)}px`);
    }
  }
  source.setAttribute('data-menu-morphed', '');
  return source;
}

/**
 * Play a native menu's close on a copy of it, and say when it has finished.
 *
 * The menu itself is unmounted the moment it closes (its closed state carries
 * no animation, so Radix lets go at once) and this stand-in does the shrinking.
 * That is not a nicety. While a menu is mounted it is one of Radix's layers,
 * and a closing menu that outlives a dialog opened from one of its rows leaves
 * `pointer-events: none` on the body for good: choose Settings, dismiss it
 * within a few frames, and nothing on the page can be clicked again. Main
 * never hit it only because its menu's exit happened to be shorter than every
 * dialog's. With the real menu gone at once, the order cannot go wrong.
 *
 * In two steps, because a ref going null does not mean the menu is going:
 * Radix composes this ref with its own and re-attaches it whenever one of them
 * changes, menu still open. So the copy is made and measured while the menu is
 * certainly in the document (React detaches a ref before it removes the node),
 * and only put on screen once the commit has shown the menu really left.
 */
function prepareClose(node: HTMLElement): ((done: () => void) => void) | null {
  const wrapper = node.offsetParent as HTMLElement | null;
  if (!node.isConnected || !wrapper) return null;
  const origin = wrapper.getBoundingClientRect();
  const ghost = node.cloneNode(true) as HTMLElement;
  const scrollTop = node.scrollTop;
  // Not a menu to anything that asks: no role, no id, no hooks for a tour or a
  // test, hidden from assistive technology, out of reach of pointer and keys.
  // Nor in either of Radix's states: the stock classes it was cloned with
  // would play their own exit on `data-state="closed"`.
  for (const name of ['role', 'id', 'aria-labelledby', 'data-press', 'data-tour', 'data-testid', 'data-state']) ghost.removeAttribute(name);
  ghost.setAttribute('aria-hidden', 'true');
  ghost.setAttribute('inert', '');
  ghost.setAttribute('data-menu-ghost', '');
  Object.assign(ghost.style, {
    position: 'fixed',
    left: `${origin.left + node.offsetLeft}px`,
    top: `${origin.top + node.offsetTop}px`,
    width: `${node.offsetWidth}px`,
    height: `${node.offsetHeight}px`,
    maxHeight: 'none',
    margin: '0',
    overflow: 'hidden',
    pointerEvents: 'none',
    transformOrigin: getComputedStyle(node).transformOrigin,
  });
  return (done) => {
    document.body.appendChild(ghost);
    ghost.scrollTop = scrollTop;
    const name = getComputedStyle(ghost).animationName;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      ghost.remove();
      done();
    };
    // No stylesheet (a unit test), or nothing to play: there is no close to wait for.
    if (!name || name === 'none') return finish();
    ghost.addEventListener('animationend', (event) => { if (event.target === ghost) finish(); });
    ghost.addEventListener('animationcancel', (event) => { if (event.target === ghost) finish(); });
    // A tab put in the background mid-close never reports an end.
    window.setTimeout(finish, 1000);
  };
}

/** How long after opening a release in place is the click that opened it. */
const OPENING_CLICK_MS = 450;

/**
 * When an event happened, on `performance.now()`'s clock: not when a handler
 * got round to it. A page busy rendering handles input late, and timed by the
 * handler an ordinary click read as a press held on purpose, so its release
 * chose the row under it. Seen in CI on 2026-12-06: the release came about a
 * quarter of a second after the home menu opened, and was handled nearly half
 * a second after. Where an event is stamped on another clock (jsdom uses
 * `Date.now()`), the handler's time is all there is.
 */
function happenedAt(event: { timeStamp: number }): number {
  const now = performance.now();
  const stamp = event.timeStamp;
  return Number.isFinite(stamp) && stamp > 0 && stamp <= now ? stamp : now;
}
/** Travel, in px, past which a release is a choice and not that click. */
const OPENING_CLICK_SLOP = 6;
/** Where the last press landed — the press that opened a menu, when one just did. */
let lastPress: { x: number; y: number } | null = null;
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', (event) => { lastPress = { x: event.clientX, y: event.clientY }; }, true);
}

/**
 * The trigger, which goes solid white while its menu is open.
 *
 * `asChild` is the norm at these call sites (the trigger is a `Button`), and
 * Radix's Slot concatenates className onto the child — so this lands on the
 * real button rather than replacing whatever it already wore.
 */
const DropdownMenuTrigger = React.forwardRef<
  React.ElementRef<typeof DropdownMenuPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Trigger> & {
    /**
     * Skip the lit open state. It was drawn for the round glass buttons — a
     * ⋮ going solid white reads as pressed — but on a text trigger, a page
     * heading with a chevron, the same rule paints a white slab behind the
     * words. Such a trigger shows its own open state (the chevron's fill).
     */
    plain?: boolean;
  }
>(({ className, plain, ...props }, ref) => (
  <DropdownMenuPrimitive.Trigger
    ref={ref}
    className={cn(
      "transition-colors duration-fast",
      !plain && "data-[state=open]:!bg-white data-[state=open]:!text-black",
      // No z-index here on purpose. Lifting the trigger over the scrim cannot
      // work — see MenuScrim — so the scrim is cut open around it instead, and
      // the button stays exactly where its call site put it.
      !plain && "data-[state=open]:shadow-sm",
      className,
    )}
    {...props}
  />
));
DropdownMenuTrigger.displayName = DropdownMenuPrimitive.Trigger.displayName;

const DropdownMenuGroup = DropdownMenuPrimitive.Group;

/**
 * The dim behind a card menu, with the trigger punched out of it.
 *
 * Two earlier attempts failed for the same reason. Raising the trigger over the
 * scrim needs it to win a z-index race, and it cannot: `AppHeader` and the tab
 * bar are `fixed z-[10001]`, a dnd-kit drag transform and a `backdrop-filter`
 * glass tile each establish a stacking context of their own, and nothing inside
 * one can be painted above something outside it no matter what z-index it
 * carries. The button went white and stayed under the blur.
 *
 * So nothing is reordered. The scrim is clipped so the trigger's own patch of
 * screen is never painted over in the first place — no dim there and, because
 * `backdrop-filter` only applies where the element actually paints, no blur
 * either. The real button shows through, crisp and lit, wherever it happens to
 * live in the tree. This is what an iOS context menu does.
 *
 * A browser without `clip-path: path()` gets an uncut scrim, which is the old
 * behaviour rather than a broken one.
 */
/**
 * The trigger's own corner rounding, in px, so the hole is the same shape as
 * the button rather than a squircle drawn around a circle.
 *
 * `rounded-full` computes to `9999px` — a real value, not a keyword, and only
 * "circle" once `scrimCutout` clamps it to half the box. A percentage has to be
 * resolved against the box first. Undefined when there is nothing to read
 * (jsdom reports an empty string), which leaves the default rounding in place.
 */
function triggerRadius(el: HTMLElement, box: DOMRect): number | undefined {
  const raw = getComputedStyle(el).borderTopLeftRadius;
  const v = parseFloat(raw);
  if (!Number.isFinite(v)) return undefined;
  return raw.trimEnd().endsWith('%') ? (v / 100) * box.width : v;
}

function MenuScrim({ className }: { className?: string }) {
  const [clip, setClip] = React.useState<string | undefined>(undefined);
  const ref = React.useRef<HTMLDivElement>(null);

  React.useLayoutEffect(() => {
    const measure = () => {
      // Radix keeps exactly one menu open at a time, so this is unambiguous.
      const trigger = document.querySelector<HTMLElement>(
        '[aria-haspopup="menu"][data-state="open"]',
      );
      const t = trigger?.getBoundingClientRect();
      // This scrim is `fixed inset-0`, so its box is the viewport — but it is
      // measured rather than assumed, because the one that is not (see
      // ExpandedOverlay) cost a misplaced hole and a gap along the bottom.
      const box = ref.current?.getBoundingClientRect();
      setClip(box && t && trigger
        ? scrimCutout(box.width, box.height, {
            left: t.left - box.left, top: t.top - box.top, width: t.width, height: t.height,
          }, triggerRadius(trigger, t))
        : undefined);
    };
    measure();
    // The scrim is `fixed`, so its coordinates are the viewport's: anything
    // that moves the trigger within it has to move the hole too.
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, []);

  return <div ref={ref} aria-hidden style={{ clipPath: clip }} className={className} />;
}

const DropdownMenuPortal = DropdownMenuPrimitive.Portal;

const DropdownMenuSub = DropdownMenuPrimitive.Sub;

const DropdownMenuRadioGroup = DropdownMenuPrimitive.RadioGroup;

const DropdownMenuSubTrigger = React.forwardRef<
  React.ElementRef<typeof DropdownMenuPrimitive.SubTrigger>,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.SubTrigger> & {
    inset?: boolean;
  }
>(({ className, inset, children, ...props }, ref) => (
  <DropdownMenuPrimitive.SubTrigger
    ref={ref}
    className={cn(
      "flex cursor-default select-none items-center rounded-md px-2.5 py-2 text-sm outline-none data-[state=open]:bg-accent focus:bg-accent data-[highlighted]:bg-accent active:bg-accent",
      inset && "pl-8",
      className,
    )}
    {...props}
  >
    {children}
    <ChevronRight className="ml-auto h-4 w-4" />
  </DropdownMenuPrimitive.SubTrigger>
));
DropdownMenuSubTrigger.displayName = DropdownMenuPrimitive.SubTrigger.displayName;

const DropdownMenuSubContent = React.forwardRef<
  React.ElementRef<typeof DropdownMenuPrimitive.SubContent>,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.SubContent>
>(({ className, ...props }, ref) => {
  const native = React.useContext(NativeMenuContext);
  return (
    <DropdownMenuPrimitive.SubContent
      ref={ref}
      data-appearance={native ?? undefined}
      className={cn(
        "z-[10060] min-w-[8rem] overflow-hidden rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2",
        native && "menu-native",
        className,
      )}
      data-menu-sub={native ? "" : undefined}
      {...props}
    />
  );
});
DropdownMenuSubContent.displayName = DropdownMenuPrimitive.SubContent.displayName;

const DropdownMenuContent = React.forwardRef<
  React.ElementRef<typeof DropdownMenuPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Content> & {
    /**
     * Draw the app's blurred scrim behind the menu, and grow the menu out of
     * its trigger rather than fading it in alongside.
     *
     * For the card menus — the `⋮` ones — where the menu is the only thing
     * that matters while it is up. Left off for the incidental dropdowns (a
     * sort order, a picker) where blurring the whole page to choose "Name"
     * would be a lot of ceremony.
     */
    scrim?: boolean;
    /**
     * Draw the menu the way iOS draws its own: a card of glass in the page's
     * appearance (dark over a dark page), 250 wide, with a leading tick and
     * icon column and inset hairlines between sections — and nothing done to
     * the page behind it. The iOS app shows these same menus as a real
     * `UIMenu`; this is that menu's twin for everywhere the web draws it.
     * The look is `.menu-native` in index.css, measured off the system menu.
     *
     * Takes the place of `scrim`: a native menu does not dim or blur the page.
     */
    native?: boolean;
    /**
     * With `native`: open over the trigger, not beneath it, the way the
     * system's menus do. `"bar"` (or `true`) is a round button in a bar: the
     * menu's corner sits 4pt outside the button's. `"text"` is a heading that
     * is itself the trigger: the menu's corner lands on the words' own corner
     * — the call site says how far inside the trigger's box they start, with
     * `--mn-cover-inset` for the top and `alignOffset` for the side.
     */
    cover?: boolean | "bar" | "text";
  }
>(({ className, sideOffset, scrim: scrimProp, native, cover, children, onPointerUpCapture, onPointerDownCapture, onPointerMoveCapture, onPointerCancelCapture, onPointerLeave, ...props }, ref) => {
  const { isDarkBackground } = useBackgroundContext();
  const appearance = native ? (isDarkBackground ? "dark" : "light") : null;
  // A native menu leaves the page alone.
  const scrim = scrimProp && !native;
  const covering = !!(native && cover);

  // The control the menu replaced, given back when the close has finished
  // playing — on a copy, the menu itself having unmounted the moment it closed
  // (see `playClose`). Reopened before then, the control stays hidden: it
  // belongs to the new menu.
  const morphed = React.useRef<HTMLElement | null>(null);
  const mounted = React.useRef<HTMLDivElement | null>(null);
  const openedAt = React.useRef(0);
  const setNode = React.useCallback((node: HTMLDivElement | null) => {
    if (typeof ref === 'function') ref(node);
    else if (ref) ref.current = node;
    if (!native) return;
    if (node) {
      // The same menu, its ref re-attached: nothing has opened.
      if (mounted.current === node) return;
      mounted.current = node;
      openedAt.current = performance.now();
      if (covering) morphed.current = beginMorph(node);
      return;
    }
    const previous = mounted.current;
    if (!previous) return;
    const play = prepareClose(previous);
    queueMicrotask(() => {
      // Still there: only the ref moved.
      if (previous.isConnected) return;
      if (mounted.current === previous) mounted.current = null;
      const source = morphed.current;
      morphed.current = null;
      const giveBack = () => { if (source && morphed.current !== source) source.removeAttribute('data-menu-morphed'); };
      if (play) play(giveBack);
      else giveBack();
    });
  }, [ref, native, covering]);

  // A menu that opens over its trigger opens under the pointer. Radix opens
  // on pointer-down and chooses an item on a pointer-up it did not see go
  // down — which is how press, drag, release works — so with a mouse the
  // click that opened the menu would also choose whichever row landed under
  // it. A release that comes at once, where the press was, is that same
  // click, and is not passed on. An ordinary click on a row is untouched: it
  // chooses on `click`, not on the release.
  const handlePointerUpCapture = (event: React.PointerEvent<HTMLDivElement>) => {
    onPointerUpCapture?.(event);
    endPress(event);
    if (!covering) return;
    if (!lastPress || happenedAt(event) - openedAt.current > OPENING_CLICK_MS) return;
    if (Math.hypot(event.clientX - lastPress.x, event.clientY - lastPress.y) <= OPENING_CLICK_SLOP) event.stopPropagation();
  };

  // Where the menu is being pressed, for the glow the glass gives off around
  // a finger (see `--mn-glow` in index.css). Straight onto the element: this
  // moves with the pointer, and nothing in React needs to know.
  const trackPress = (event: React.PointerEvent<HTMLDivElement>) => {
    const el = event.currentTarget;
    const box = el.getBoundingClientRect();
    el.style.setProperty('--mn-px', `${(event.clientX - box.left).toFixed(1)}px`);
    el.style.setProperty('--mn-py', `${(event.clientY - box.top).toFixed(1)}px`);
  };
  const endPress = (event: React.PointerEvent<HTMLDivElement>) => event.currentTarget.removeAttribute('data-press');
  const handlePointerDownCapture = (event: React.PointerEvent<HTMLDivElement>) => {
    onPointerDownCapture?.(event);
    trackPress(event);
    event.currentTarget.setAttribute('data-press', '');
  };
  const handlePointerMoveCapture = (event: React.PointerEvent<HTMLDivElement>) => {
    onPointerMoveCapture?.(event);
    if (event.currentTarget.hasAttribute('data-press')) trackPress(event);
  };
  const handlePointerCancelCapture = (event: React.PointerEvent<HTMLDivElement>) => {
    onPointerCancelCapture?.(event);
    endPress(event);
  };
  const handlePointerLeave = (event: React.PointerEvent<HTMLDivElement>) => {
    onPointerLeave?.(event);
    endPress(event);
  };
  return (
  <>
    {/* Its own portal, not a sibling of the content inside one.
        Radix's Portal renders `<Primitive.div asChild>`, which is
        `Children.only` — and a `{cond && ...}` that evaluates to `false`
        still counts as a second child, so every menu WITHOUT a scrim threw.
        One child each. It mounts and unmounts with the menu, so it needs no
        open state of its own; Radix already blocks outside interaction while a
        menu is up, leaving this with nothing to do but be seen. */}
    {scrim && (
      <DropdownMenuPrimitive.Portal>
        <MenuScrim
          className={cn(
            // Under the app chrome, not over it.
            //
            // AppHeader is `fixed z-[10001]` and the tab bar likewise — both
            // are stacking contexts, so a scrim above them covers everything
            // inside them and nothing within can climb back out. The header's
            // own ⋮ went white and then disappeared under the dim. Below them
            // the chrome and its lit trigger stay visible, and a trigger in
            // ordinary page flow still lifts clear on its own.
            "fixed inset-0 z-[10000] animate-in fade-in-0 duration-base",
            OVERLAY_SCRIM,
          )}
        />
      </DropdownMenuPrimitive.Portal>
    )}
    {/* iOS Safari's bar bands, matched to the scrim (OVERLAY_SCRIM: black at
        30%). Its own portal, and a plain wrapper for the Portal's one-child
        rule. AFTER the scrim's portal, at the scrim's z-index: Safari colours
        each bar from the first fixed box it finds at that edge of the
        viewport, and a viewport-sized dimming scrim found first is one it
        keeps the previous colour for — the bands stayed undimmed while every
        other overlay's went dark. Later in tree order the slivers are above
        the scrim and are what it finds; below the header, so they never tint
        its controls — see EdgeSampleSlivers. */}
    {scrim && (
      <DropdownMenuPrimitive.Portal>
        <div><EdgeSampleSlivers dim={0.3} zIndex={10000} /></div>
      </DropdownMenuPrimitive.Portal>
    )}
    <DropdownMenuPrimitive.Portal>
      <DropdownMenuPrimitive.Content
      ref={setNode}
      onPointerUpCapture={native ? handlePointerUpCapture : onPointerUpCapture}
      onPointerDownCapture={native ? handlePointerDownCapture : onPointerDownCapture}
      onPointerMoveCapture={native ? handlePointerMoveCapture : onPointerMoveCapture}
      onPointerCancelCapture={native ? handlePointerCancelCapture : onPointerCancelCapture}
      onPointerLeave={native ? handlePointerLeave : onPointerLeave}
      // Covering the trigger, the offset is the menu's own business (a
      // negative margin in .menu-native), so Radix is asked for none.
      sideOffset={sideOffset ?? (native && cover ? 0 : native ? 8 : 4)}
      data-appearance={appearance ?? undefined}
      data-cover={native && cover ? (cover === "text" ? "text" : "bar") : undefined}
      // Radix computes the corner nearest the trigger. Scaling from there is
      // what makes the menu look like it unfolded out of the button; the
      // default origin scales it from its own middle, which reads as a
      // separate object arriving.
      style={scrim || native ? { transformOrigin: "var(--radix-dropdown-menu-content-transform-origin)" } : undefined}
      className={cn(
        // Never taller than the room Radix measured beneath (or above) the
        // trigger: a long menu — every room of a big home — scrolls inside
        // its own box rather than running off the bottom of a phone.
        "z-[10060] min-w-[8rem] max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto overflow-x-hidden overscroll-contain rounded-xl border bg-popover p-1 text-popover-foreground shadow-md data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2",
        scrim && [
          "border-0 shadow-2xl duration-base",
          // Overrides the 95% above — a menu that grows from 75% at the
          // trigger's corner is legible as one movement out of the button.
          "data-[state=open]:zoom-in-75 data-[state=closed]:zoom-out-75",
          // It is coming OUT of the button, not sliding in beside it.
          "data-[side=bottom]:slide-in-from-top-0 data-[side=top]:slide-in-from-bottom-0",
          "data-[side=left]:slide-in-from-right-0 data-[side=right]:slide-in-from-left-0",
          // Real translucency instead of the opaque `bg-popover` above — the
          // same recipe `headerGlassClass` uses for the header's own glass
          // plates (parob/homecast-cloud#199), so a card menu reads as one
          // material with the chrome it grew out of, not a solid sheet on
          // top of it. `bg-popover/80` still tracks `--popover` per theme,
          // so dark mode is unaffected.
          "bg-popover/80 backdrop-blur-xl backdrop-saturate-150",
        ],
        // Its open and close are the system menu's, as keyframes in
        // index.css beside the rest of `.menu-native`; they replace the
        // zoom-and-fade the classes above ask for.
        native && "menu-native",
        className,
      )}
      {...props}
      >
        <NativeMenuContext.Provider value={appearance}>{children}</NativeMenuContext.Provider>
      </DropdownMenuPrimitive.Content>
    </DropdownMenuPrimitive.Portal>
  </>
  );
});
DropdownMenuContent.displayName = DropdownMenuPrimitive.Content.displayName;

const DropdownMenuItem = React.forwardRef<
  React.ElementRef<typeof DropdownMenuPrimitive.Item>,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Item> & {
    inset?: boolean;
  }
>(({ className, inset, ...props }, ref) => (
  <DropdownMenuPrimitive.Item
    ref={ref}
    className={cn(
      "relative flex cursor-default select-none items-center rounded-md px-2.5 py-2 text-sm outline-none transition-colors data-[disabled]:pointer-events-none data-[disabled]:opacity-50 focus:bg-accent focus:text-accent-foreground data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground active:bg-accent active:text-accent-foreground",
      inset && "pl-8",
      className,
    )}
    {...props}
  />
));
DropdownMenuItem.displayName = DropdownMenuPrimitive.Item.displayName;

const DropdownMenuCheckboxItem = React.forwardRef<
  React.ElementRef<typeof DropdownMenuPrimitive.CheckboxItem>,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.CheckboxItem>
>(({ className, children, checked, ...props }, ref) => (
  <DropdownMenuPrimitive.CheckboxItem
    ref={ref}
    className={cn(
      "relative flex cursor-default select-none items-center rounded-md py-1.5 pl-8 pr-2 text-sm outline-none transition-colors data-[disabled]:pointer-events-none data-[disabled]:opacity-50 focus:bg-accent focus:text-accent-foreground data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground active:bg-accent active:text-accent-foreground",
      className,
    )}
    checked={checked}
    {...props}
  >
    <span className="absolute left-2 flex h-3.5 w-3.5 items-center justify-center">
      <DropdownMenuPrimitive.ItemIndicator>
        <Check className="h-4 w-4" />
      </DropdownMenuPrimitive.ItemIndicator>
    </span>
    {children}
  </DropdownMenuPrimitive.CheckboxItem>
));
DropdownMenuCheckboxItem.displayName = DropdownMenuPrimitive.CheckboxItem.displayName;

const DropdownMenuRadioItem = React.forwardRef<
  React.ElementRef<typeof DropdownMenuPrimitive.RadioItem>,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.RadioItem>
>(({ className, children, ...props }, ref) => (
  <DropdownMenuPrimitive.RadioItem
    ref={ref}
    className={cn(
      "relative flex cursor-default select-none items-center rounded-md py-1.5 pl-8 pr-2 text-sm outline-none transition-colors data-[disabled]:pointer-events-none data-[disabled]:opacity-50 focus:bg-accent focus:text-accent-foreground data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground active:bg-accent active:text-accent-foreground",
      className,
    )}
    {...props}
  >
    <span className="absolute left-2 flex h-3.5 w-3.5 items-center justify-center">
      <DropdownMenuPrimitive.ItemIndicator>
        <Circle className="h-2 w-2 fill-current" />
      </DropdownMenuPrimitive.ItemIndicator>
    </span>
    {children}
  </DropdownMenuPrimitive.RadioItem>
));
DropdownMenuRadioItem.displayName = DropdownMenuPrimitive.RadioItem.displayName;

const DropdownMenuLabel = React.forwardRef<
  React.ElementRef<typeof DropdownMenuPrimitive.Label>,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Label> & {
    inset?: boolean;
  }
>(({ className, inset, ...props }, ref) => (
  <DropdownMenuPrimitive.Label
    ref={ref}
    data-menu-label=""
    className={cn("px-2 py-1.5 text-sm font-semibold", inset && "pl-8", className)}
    {...props}
  />
));
DropdownMenuLabel.displayName = DropdownMenuPrimitive.Label.displayName;

const DropdownMenuSeparator = React.forwardRef<
  React.ElementRef<typeof DropdownMenuPrimitive.Separator>,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Separator>
>(({ className, ...props }, ref) => (
  <DropdownMenuPrimitive.Separator ref={ref} className={cn("-mx-1 my-1 h-px bg-muted", className)} {...props} />
));
DropdownMenuSeparator.displayName = DropdownMenuPrimitive.Separator.displayName;

const DropdownMenuShortcut = ({ className, ...props }: React.HTMLAttributes<HTMLSpanElement>) => {
  return <span className={cn("ml-auto text-xs tracking-widest opacity-60", className)} {...props} />;
};
DropdownMenuShortcut.displayName = "DropdownMenuShortcut";

export {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuCheckboxItem,
  DropdownMenuRadioItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuGroup,
  DropdownMenuPortal,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuRadioGroup,
};
