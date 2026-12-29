// The Cursor SDK's state of one agent, in memory. The SDK's file stores are for agents that outlive their process; ours
// never do (after a restart, a new agent gets the conversation from Pi Roam). Its JSONL store must not come back: it
// writes the whole file again for each streamed piece of text, one queue for the process, so a long answer wrote
// hundreds of gigabytes and held up every other agent, even after it had ended.

import {
	composeLocalAgentStore,
	type LocalAgentDocument,
	type LocalAgentRunDocument,
	type LocalAgentStore,
	paginateAgentDocuments,
	paginateCheckpointBlobIds,
	paginateRunDocuments,
} from "@cursor/sdk";

/** Whether `value` is one of `wanted`; none wanted: every one is. */
const among = (wanted: readonly string[] | undefined, value: string) =>
	wanted === undefined || wanted.length === 0 || wanted.includes(value);

/** A store for one agent. It goes with the agent: nothing is written to disk. */
export function memoryStore(): LocalAgentStore {
	const agents = new Map<string, LocalAgentDocument>();
	const runs = new Map<string, LocalAgentRunDocument>();
	const blobs = new Map<string, Map<string, Uint8Array>>();

	const putAgent = async ({ agent }: { readonly agent: LocalAgentDocument }) => {
		agents.set(agent.agentId, agent);
		return agent;
	};
	const putRun = async ({ run }: { readonly run: LocalAgentRunDocument }) => {
		runs.set(run.runId, run);
		return run;
	};
	const putBlob = async (blob: { readonly agentId: string; readonly blobId: string; readonly data: Uint8Array }) => {
		const own = blobs.get(blob.agentId) ?? new Map<string, Uint8Array>();
		blobs.set(blob.agentId, own);
		own.set(blob.blobId, blob.data);
	};

	const store = composeLocalAgentStore({
		agents: {
			get: async ({ agentId }) => agents.get(agentId) ?? null,
			create: putAgent,
			update: putAgent,
			delete: async ({ filter }) => {
				for (const { agentId, cwd } of [...agents.values()])
					if (among(filter.agentIds, agentId) && (filter.cwd === undefined || filter.cwd === cwd))
						agents.delete(agentId);
			},
			list: async (input) => paginateAgentDocuments([...agents.values()], input?.filter),
		},
		runs: {
			get: async ({ agentId, runId }) => {
				const run = runs.get(runId);
				return run?.agentId === agentId ? run : null;
			},
			create: putRun,
			update: putRun,
			delete: async ({ filter }) => {
				for (const { runId, agentId } of [...runs.values()])
					if (among(filter.runIds, runId) && among(filter.agentIds, agentId)) runs.delete(runId);
			},
			list: async (input) =>
				paginateRunDocuments(
					[...runs.values()].filter(
						({ runId, agentId }) =>
							among(input?.filter?.runIds, runId) && among(input?.filter?.agentIds, agentId),
					),
					input?.filter,
				),
		},
		checkpoints: {
			get: async ({ agentId, blobId }) => blobs.get(agentId)?.get(blobId) ?? null,
			create: putBlob,
			update: putBlob,
			delete: async ({ filter }) => {
				for (const [agentId, own] of blobs)
					if (among(filter.agentIds, agentId))
						for (const blobId of [...own.keys()]) if (among(filter.blobIds, blobId)) own.delete(blobId);
			},
			list: async (input) =>
				paginateCheckpointBlobIds(
					[...blobs].flatMap(([agentId, own]) =>
						among(input?.filter?.agentIds, agentId)
							? [...own.keys()].filter((blobId) => among(input?.filter?.blobIds, blobId))
							: [],
					),
					input?.filter,
				),
		},
		// The bridge reads the stream itself (`onDelta`): the log of it, for a replay, is never read.
		runEvents: {
			append: async () => {
				throw new Error("cursor: run events are not kept");
			},
			list: async () => ({ items: [] }),
			delete: async () => {},
		},
	});
	return { ...store, persistRunEvents: false };
}
