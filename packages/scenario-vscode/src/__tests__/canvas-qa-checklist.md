# Component Canvas — Designer QA Checklist

Repeatable acceptance gate for canvas surface changes.
Run against the audited component set after any canvas UI or renderer modification.

## Audited Components

- CriticalJourneyCard
- DashboardHeader
- DateRangePicker
- DelayedHealthSection
- DelayedInsightsDrawer
- EmptyState
- ErrorBanner

## Per-Component Verification

For **each** component above, verify these steps:

### 1. Variant Selection
- [ ] Select each variant in the layer tree
- [ ] Variant card highlights on canvas
- [ ] Properties panel populates with correct node data
- [ ] Breadcrumb updates in toolbar

### 2. Node Selection
- [ ] Click a frame node on canvas → selected state visible
- [ ] Click a text node → text properties section appears
- [ ] Click nested node → correct node highlighted in layers

### 3. Fill / Background Editing
- [ ] Change fill color via hex input → canvas updates immediately
- [ ] Change fill color via color picker → same result as hex input
- [ ] Select a color token from dropdown → fill shows token value
- [ ] Change fill opacity → canvas shows semi-transparent fill
- [ ] Add a second fill via "+" → new color row appears
- [ ] Remove a fill via "-" → fill row removed, canvas updates
- [ ] Fill edit clears stale styleHints.css background (no visual revert on re-render)

### 4. Stroke Editing
- [ ] Change stroke color → canvas border updates
- [ ] Change stroke width → canvas border thickness updates
- [ ] Change stroke opacity → border becomes semi-transparent

### 5. Padding / Margin / Gap
- [ ] Change horizontal padding → visible layout change on canvas
- [ ] Change vertical padding → visible layout change on canvas
- [ ] Select spacing token for padding → token value applied
- [ ] Change margin H/V → visible spacing around node
- [ ] Change gap → child spacing updates on canvas
- [ ] Switching flow mode does NOT reset padding/margin/gap values

### 6. Typography (text nodes only)
- [ ] Change font family → rendered text updates
- [ ] Change font weight → rendered text updates
- [ ] Change font size → rendered text updates
- [ ] Change line height → vertical spacing updates
- [ ] Change letter spacing → character spacing updates
- [ ] Change text align (left/center/right) → text alignment updates

### 7. Layout Mode
- [ ] Switch to Row → children flow horizontally
- [ ] Switch to Column → children flow vertically
- [ ] Switch to Wrap → children wrap at container width
- [ ] Switch to Grid → children laid out in grid
- [ ] Wrap/Grid disabled when node is not a frame

### 8. Alignment Grid
- [ ] Click grid cell → node alignment changes visually
- [ ] Active cell reflects current alignItems/justifyContent

### 9. Position / Transform
- [ ] Edit X/Y → node shifts on canvas
- [ ] Edit rotation → node rotates on canvas
- [ ] Click flip H → node flips horizontally
- [ ] Click flip V → node flips vertically

### 10. Effects
- [ ] Edit shadow value → boxShadow renders on canvas
- [ ] Add an effect via "+" → default shadow added

### 11. Opacity / Radius
- [ ] Change opacity → canvas node transparency updates
- [ ] Change corner radius → canvas node rounded corners update
- [ ] Select radius token → token value applied

### 12. Clip Content
- [ ] Toggle clip content → overflow hidden toggled on canvas

### 13. Save / Reload Persistence
- [ ] Make an edit → Save button enables
- [ ] Click Save → variant saved (no error)
- [ ] Reload canvas (switch page and back) → edit persists
- [ ] Designoverrides applied correctly on reload

### 14. Icons
- [ ] Toolbar: Matrix/Strip/Detail buttons show SVG icons, not Unicode
- [ ] Toolbar: Zoom +/-/Fit buttons show SVG icons
- [ ] Properties: Flow direction buttons show SVG icons
- [ ] Properties: Flip H/V, Rotate show SVG icons
- [ ] Properties: Text align buttons show SVG icons
- [ ] Properties: Spacing labels show SVG icons
- [ ] Properties: Color picker/remove buttons show SVG icons
- [ ] Layers: Role icons use SVG, not Unicode

### 15. Read-Only / Removed Controls
- [ ] No Z-index field visible
- [ ] No Distribute button visible
- [ ] No Border box checkbox visible
- [ ] No Export section visible
- [ ] No gradient dropdown for text color
- [ ] No Linear/Radial fill type options
- [ ] Unsupported properties section shows "(read-only)"

## Pass Criteria

All checkboxes above must pass for every audited component.
Any failure blocks the canvas change from shipping.
