// Road panel control state extracted from app.js: freight/doors button
// labels, disabled flags and title wording. Pure; DOM stays in app.js.

export function roadControlsState({attached,velocity,lowering,open,reason}){
  const moving=Math.abs(velocity)>.015;
  return {
    freightLabel:attached?'摘下货厢':'挂接货厢',
    freightDisabled:Boolean(reason),
    freightTitle:reason || '在牵引座挂接或摘下独立货厢',
    doorsHidden:!attached,
    doorsDisabled:moving||lowering,
    doorsLabel:open?'关厢门':'开厢门',
  };
}
