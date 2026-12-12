// Registry reads return detached projections. Do not retain agent objects, inputs or job output.
export function readActivity(ctx, turns, pending, gateway, collect) {
  const sessions = new Set(turns);
  const owners = new Set(turns);
  const jobs = new Set();
  let waitingRequests = pending;
  // During a host reload one registry (or just one owner) may disappear.
  // Keep the other counters and the shutdown check useful in that interval.
  let partial = false;
  function sample(read) {
    try { read(); }
    catch { partial = true; }
  }
  sample(() => {
    for (const agent of ctx.get?.("agents")?.list?.() ?? []) {
      if (!agent?.id) continue;
      owners.add(agent.id);
      if (agent.status === "running") sessions.add(agent.id);
    }
  });
  let registry;
  sample(() => { registry = ctx.get?.("jobs"); });
  if (registry?.list) {
    sample(() => {
      for (const session of ctx.get?.("sessions")?.list?.() ?? []) {
        if (session?.id) owners.add(session.id);
      }
    });
    // Unowned jobs can appear in each owner's view. Count each id once.
    owners.add(undefined);
    for (const owner of owners) {
      sample(() => {
        for (const job of registry.list(owner)) {
          if ((job.status === "running" || job.status === "stopping") && !jobs.has(job.id)) {
            jobs.add(job.id);
            collect?.("job", job.owner, job.kind);
          }
        }
      });
    }
  }
  sample(() => {
    const remote = gateway?.getPendingRemoteEvents?.() ?? [];
    const questions = remote.filter(item => item.event === "approval/request" || item.event === "user-questions/request");
    waitingRequests = Math.max(waitingRequests, questions.length);
    for (const item of questions) collect?.("remote", item.agentId, item.event);
  });
  if (collect) for (const id of sessions) collect("running", id);
  return { activeTurns: sessions.size, activeJobs: jobs.size, waitingRequests, partial };
}
