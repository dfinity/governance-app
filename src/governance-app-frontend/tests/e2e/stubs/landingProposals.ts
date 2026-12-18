import { Topic } from '@icp-sdk/canisters/nns';
import { Cbor } from '@icp-sdk/core/agent';
import { IDL } from '@icp-sdk/core/candid';
import type { Page } from '@playwright/test';

import { CANISTER_ID_NNS_GOVERNANCE, CANISTER_ID_SPAM_FILTER } from '@constants/canisterIds';

// Only the fields that the login page reads. Candid lets the app decode it with its full type,
// because every field left out is optional.
const ProposalInfo = IDL.Record({
  id: IDL.Opt(IDL.Record({ id: IDL.Nat64 })),
  status: IDL.Int32,
  topic: IDL.Int32,
  ballots: IDL.Vec(IDL.Tuple(IDL.Nat64, IDL.Record({ vote: IDL.Int32, voting_power: IDL.Nat64 }))),
  proposal_timestamp_seconds: IDL.Nat64,
  reward_event_round: IDL.Nat64,
  deadline_timestamp_seconds: IDL.Opt(IDL.Nat64),
  failed_timestamp_seconds: IDL.Nat64,
  reject_cost_e8s: IDL.Nat64,
  latest_tally: IDL.Opt(
    IDL.Record({
      no: IDL.Nat64,
      yes: IDL.Nat64,
      total: IDL.Nat64,
      timestamp_seconds: IDL.Nat64,
    }),
  ),
  reward_status: IDL.Int32,
  decided_timestamp_seconds: IDL.Nat64,
  proposal: IDL.Opt(IDL.Record({ url: IDL.Text, title: IDL.Opt(IDL.Text), summary: IDL.Text })),
  proposer: IDL.Opt(IDL.Record({ id: IDL.Nat64 })),
  executed_timestamp_seconds: IDL.Nat64,
  total_potential_voting_power: IDL.Opt(IDL.Nat64),
});
const ListProposalInfoResponse = IDL.Record({ proposal_info: IDL.Vec(ProposalInfo) });
const NonConstructiveProposalIds = IDL.Record({
  abusive: IDL.Vec(IDL.Nat64),
  non_actionable: IDL.Vec(IDL.Nat64),
});

const OPEN = 1;
const EXECUTED = 4;
const ACCEPT_VOTES = 1;
const TOTAL_VOTING_POWER = 50_000_000_000_000_000n;
const HOUR = 3_600;
const DAY = 24 * HOUR;

const PROPOSALS: { id: bigint; topic: Topic; title: string; yesPercent: bigint; open: boolean }[] =
  [
    {
      id: 1_006n,
      topic: Topic.IcOsVersionDeployment,
      title: 'Update 100% of Cloud Engines to replica version 9d7a33f',
      yesPercent: 88n,
      open: false,
    },
    {
      id: 1_005n,
      topic: Topic.IcOsVersionDeployment,
      title: 'Update subnet x4jtx to replica version 9d7a33f',
      yesPercent: 88n,
      open: false,
    },
    {
      id: 1_004n,
      topic: Topic.ProtocolCanisterManagement,
      title: 'Unpause canister migrations',
      yesPercent: 87n,
      open: false,
    },
    {
      id: 1_003n,
      topic: Topic.IcOsVersionDeployment,
      title: 'Update 2 API boundary node(s) to replica version 9d7a33f',
      yesPercent: 89n,
      open: false,
    },
    {
      id: 1_002n,
      topic: Topic.Governance,
      title: 'Motion to publish a yearly report on the network',
      yesPercent: 2n,
      open: true,
    },
    {
      id: 1_001n,
      topic: Topic.IcOsVersionDeployment,
      title: 'Update subnet pzp6e to replica version 9d7a33f',
      yesPercent: 94n,
      open: false,
    },
  ];

const reply = (type: IDL.Type, value: unknown) =>
  Buffer.from(Cbor.encode({ status: 'replied', reply: { arg: IDL.encode([type], [value]) } }));

const listProposalsReply = () => {
  const now = BigInt(Math.floor(Date.now() / 1_000));

  return reply(ListProposalInfoResponse, {
    proposal_info: PROPOSALS.map(({ id, topic, title, yesPercent, open }) => ({
      id: [{ id }],
      status: open ? OPEN : EXECUTED,
      topic,
      ballots: [],
      proposal_timestamp_seconds: now - BigInt(DAY),
      reward_event_round: 0n,
      // 59 seconds more, so the shown minutes stay the same for the first minute after the reply.
      deadline_timestamp_seconds: [now + BigInt(3 * DAY + HOUR / 2 + 59)],
      failed_timestamp_seconds: 0n,
      reject_cost_e8s: 2_500_000_000n,
      latest_tally: [
        {
          yes: (TOTAL_VOTING_POWER * yesPercent) / 100n,
          no: TOTAL_VOTING_POWER / 1_000n,
          total: TOTAL_VOTING_POWER,
          timestamp_seconds: now,
        },
      ],
      reward_status: ACCEPT_VOTES,
      decided_timestamp_seconds: open ? 0n : now - BigInt(HOUR),
      proposal: [{ url: '', title: [title], summary: '' }],
      proposer: [{ id: 80n }],
      executed_timestamp_seconds: open ? 0n : now - BigInt(HOUR),
      total_potential_voting_power: [TOTAL_VOTING_POWER],
    })),
  });
};

/**
 * The open proposals of the login page and the answer of the spam filter, with fixed data. The
 * local network has no open proposals and no spam filter. The certified calls fail, so the page
 * keeps the query answers. The deadlines count from the time of the reply, so the time left that
 * the page shows is always the same.
 */
export const stubLandingProposals = async (page: Page) => {
  if (!CANISTER_ID_NNS_GOVERNANCE || !CANISTER_ID_SPAM_FILTER) {
    throw new Error('The canister IDs of governance and the spam filter are not defined');
  }

  const spamFilter = reply(NonConstructiveProposalIds, { abusive: [], non_actionable: [] });

  await page.route(`**/canister/${CANISTER_ID_NNS_GOVERNANCE}/query`, async (route) => {
    if (route.request().postDataBuffer()?.toString('utf-8').includes('list_proposals')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/cbor',
        body: listProposalsReply(),
      });
    } else {
      await route.continue();
    }
  });
  await page.route(`**/canister/${CANISTER_ID_NNS_GOVERNANCE}/call`, async (route) => {
    if (route.request().postDataBuffer()?.toString('utf-8').includes('list_proposals')) {
      await route.abort();
    } else {
      await route.continue();
    }
  });
  await page.route(`**/canister/${CANISTER_ID_SPAM_FILTER}/query`, (route) =>
    route.fulfill({ status: 200, contentType: 'application/cbor', body: spamFilter }),
  );
  await page.route(`**/canister/${CANISTER_ID_SPAM_FILTER}/call`, (route) => route.abort());
};
