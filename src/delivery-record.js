// Delivery record formatting extracted from app.js so the god module only
// wires scene, input and scheduling. The CSV layout is unchanged.

export function buildDeliveryRecord(record,route,limits){
  const offset=record.offsetMeters.toFixed(2),angle=record.headingDegrees.toFixed(1);
  // CSV route names may include commas or double quotes.
  const csvName=/[",\n\r]/.test(route.recordName) ? '"'+route.recordName.replace(/"/g,'""')+'"' : route.recordName;
  const csv=[
    '模拟场景,交付状态,停靠偏差(m),允许偏差(m),朝向偏差(度),允许朝向偏差(度),路线版本,货厢四角',
    [csvName,'支腿已落地',offset,limits.meters,angle,limits.degrees,route.version,'线内'].join(',')
  ].join('\r\n');
  return {offset,angle,filename:route.recordName+'记录.csv',
    href:'data:text/csv;charset=utf-8,'+encodeURIComponent('\uFEFF'+csv)};
}
