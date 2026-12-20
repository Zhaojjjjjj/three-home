// Job readout formatting extracted from app.js so the god module only
// wires scene, input and scheduling. The readout wording is unchanged;
// pose is the docking result when attached, null while picking up.

export function formatJobReadout(snapshot,pose){
  const pickup=!snapshot.attached;
  const range=pickup?snapshot.distance:pose.offsetMeters;
  const angle=pickup?Math.abs(snapshot.yawError)*180/Math.PI:pose.headingDegrees;
  let hint=pickup?'对准后挂接':'整厢已入线，请驻车';
  if(snapshot.lowering)hint='支腿正在落地';
  else if(snapshot.doorsBusy)hint='请先关闭厢门';
  else if(pose&&!pose.inside)hint=range<4?pose.corner+'越线 '+pose.excess.toFixed(2)+' m':'驶向绿色车位';
  else if(Math.abs(snapshot.velocity)>.015)hint='先减速并制动停车';
  return `${pickup?'取货对准':'距交付点'} ${range.toFixed(1)}m · 角差 ${angle.toFixed(0)}° · ${hint}`;
}
