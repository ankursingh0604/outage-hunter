import { offsetOf } from '../yamlutil.js';

const WORKLOADS = {
  Deployment: ['spec', 'template', 'spec'],
  StatefulSet: ['spec', 'template', 'spec'],
  DaemonSet: ['spec', 'template', 'spec'],
  ReplicaSet: ['spec', 'template', 'spec'],
  Job: ['spec', 'template', 'spec'],
  CronJob: ['spec', 'jobTemplate', 'spec', 'template', 'spec'],
  Pod: ['spec'],
};

function get(obj, path) {
  return path.reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

/** Yield every container of every workload in a YAML file. */
function* containers(ctx) {
  for (const { doc, value } of ctx.yaml()) {
    if (!value || typeof value !== 'object') continue;
    const podPath = WORKLOADS[value.kind];
    if (!podPath || typeof value.apiVersion !== 'string') continue;
    const podSpec = get(value, podPath);
    if (!podSpec || !Array.isArray(podSpec.containers)) continue;
    for (let i = 0; i < podSpec.containers.length; i++) {
      const c = podSpec.containers[i];
      if (!c || typeof c !== 'object') continue;
      const path = [...podPath, 'containers', i];
      yield { doc, value, container: c, path, name: c.name || `#${i + 1}` };
    }
  }
}

export const missingMemoryLimit = {
  id: 'k8s-missing-memory-limit',
  title: 'Container with no memory limit',
  severity: 'medium',
  category: 'Kubernetes failure modes',
  languages: ['yaml'],
  incidents: ['bluematador-2019-06'],
  why: 'A container with no memory limit can use all of a node\'s memory. When it does, the kernel starts killing processes and the kubelet marks the node unhealthy, taking every other pod on that node down too. Blue Matador\'s node outages traced back to pods with no requests or limits.',
  fix: 'Set resources.requests.memory and resources.limits.memory on every container. Start with the observed peak plus headroom, and keep requests close to limits for critical services.',
  check(ctx) {
    const out = [];
    for (const { doc, value, container, path, name } of containers(ctx)) {
      const limit = get(container, ['resources', 'limits', 'memory']);
      if (limit != null && limit !== '') continue;
      out.push({
        offset: offsetOf(doc, path),
        message: `${value.kind} "${get(value, ['metadata', 'name']) || '?'}": container "${name}" has no memory limit, so one leak can take down the whole node.`,
      });
    }
    return out;
  },
};

export const sameLivenessReadiness = {
  id: 'k8s-liveness-equals-readiness',
  title: 'Liveness probe identical to readiness probe',
  severity: 'low',
  category: 'Kubernetes failure modes',
  languages: ['yaml'],
  incidents: ['zalando-liveness-probes'],
  why: 'Readiness decides whether a pod gets traffic. Liveness decides whether it gets killed. When they are the same check, anything that makes a pod briefly unready (a slow dependency, a long GC pause, a traffic spike) also restarts it, and restarting every pod at once turns a blip into an outage.',
  fix: 'Make liveness a cheap "is the process alive" check that never calls a database or other service, and give it a higher failureThreshold than readiness. Or drop the liveness probe entirely if the process exits on fatal errors.',
  check(ctx) {
    const out = [];
    for (const { doc, value, container, path, name } of containers(ctx)) {
      const l = container.livenessProbe;
      const r = container.readinessProbe;
      if (!l || !r) continue;
      if (JSON.stringify(l) !== JSON.stringify(r)) continue;
      out.push({
        offset: offsetOf(doc, [...path, 'livenessProbe']),
        message: `${value.kind} "${get(value, ['metadata', 'name']) || '?'}": container "${name}" uses the same probe for liveness and readiness, so a slow dependency restarts every pod.`,
      });
    }
    return out;
  },
};

export const deprecatedMasterLabel = {
  id: 'k8s-removed-master-label',
  title: 'Selects nodes by the retired "master" label',
  severity: 'high',
  category: 'Kubernetes failure modes',
  languages: ['yaml', 'terraform', 'js', 'python', 'go'],
  incidents: ['reddit-2023-03-14'],
  why: 'Kubernetes renamed node-role.kubernetes.io/master to node-role.kubernetes.io/control-plane, and from 1.24 kubeadm no longer puts the old label on control-plane nodes (the old taint followed in 1.25). Anything that still selects on the old label can match no nodes after an upgrade. Reddit\'s Pi-Day outage in 2023 happened exactly this way: Calico route reflectors selected the old label, which matched no nodes after the 1.24 upgrade.',
  fix: 'Select on node-role.kubernetes.io/control-plane instead. For tolerations, tolerate both taints while you still run clusters older than 1.24.',
  check(ctx) {
    const out = [];
    const lines = ctx.codeLines;
    const hasControlPlane = /node-role\.kubernetes\.io\/control-plane/.test(ctx.code);
    for (let i = 0; i < lines.length; i++) {
      // In YAML and Terraform any mention counts. In code, only a string that is exactly the label
      // (or a label selector built from it), so prose about the label is not flagged.
      const pattern = ctx.lang === 'yaml' || ctx.lang === 'terraform'
        ? /node-role\.kubernetes\.io\/master\b/
        : /["'`]node-role\.kubernetes\.io\/master(["'`]|\s*(=|!=)|,)/;
      if (!pattern.test(lines[i])) continue;
      const context = lines.slice(Math.max(0, i - 8), i + 1).join('\n');
      if (/tolerations/i.test(context)) {
        if (hasControlPlane) continue;
        out.push({ line: i + 1, severity: 'medium', message: 'Tolerates only the old node-role.kubernetes.io/master taint. Kubernetes 1.25+ control-plane nodes use node-role.kubernetes.io/control-plane.' });
        continue;
      }
      out.push({ line: i + 1, message: 'Selects nodes with node-role.kubernetes.io/master, a label Kubernetes 1.24 stopped applying. After an upgrade this can match no nodes.' });
    }
    return out;
  },
};
