// Attempt review formatting extracted from app.js so the god module only
// wires scene, input and scheduling. The summary wording is unchanged.

export function formatAttemptReview(count,rows,phaseNames,collisionSummary){
  const lines=rows.map(row=>{
    const stages=Object.entries(row.stages).filter(([id])=>phaseNames[id]);
    const longest=stages.sort((a,b)=>b[1]-a[1])[0];
    const detail=longest?` · 用时最长：${phaseNames[longest[0]]} ${longest[1].toFixed(1)} 秒`:'';
    const retry=row.retry?` · 第 ${row.retry} 次重试`:'';
    const collision=row.collision;
    const cause=collision ? ` · ${collisionSummary(collision)}` : '';
    return `${row.name} v${row.version}${retry} · ${row.outcome}${cause}${detail}`;
  });
  return {summary:`共 ${count} 次试跑，下列为最近 ${rows.length} 次。`,lines};
}
