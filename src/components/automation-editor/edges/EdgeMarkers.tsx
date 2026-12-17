/**
 * Arrowheads for the Flow view's connectors, defined once inside the canvas.
 *
 * Sized down from React Flow's 18x18 default: on a 2px line that read as a
 * blunt wedge rather than an arrow. `orient="auto-start-reverse"` keeps it
 * aligned on the smoothstep curve's last segment.
 */
export function EdgeMarkerDefs() {
  return (
    <svg className="absolute h-0 w-0" aria-hidden="true">
      <defs>
        <marker
          id="hc-edge-arrow"
          viewBox="0 0 10 10"
          refX="9"
          refY="5"
          markerWidth="5"
          markerHeight="5"
          orient="auto-start-reverse"
          markerUnits="strokeWidth"
        >
          <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="hsl(var(--muted-foreground))" />
        </marker>
      </defs>
    </svg>
  );
}
