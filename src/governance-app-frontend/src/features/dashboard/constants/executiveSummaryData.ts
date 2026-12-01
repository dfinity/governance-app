import type { MonthlyGovernanceSummary } from '../types/executiveSummary';

/**
 * ============================================================================
 * MONTHLY GOVERNANCE EXECUTIVE SUMMARY — Static Data
 * ============================================================================
 *
 * This file contains the hardcoded data shown in the Executive Summary card
 * on the Dashboard. It must be updated manually each month.
 *
 * HOW TO UPDATE:
 *   1. Gather the raw governance data for the month (proposal counts, key
 *      changes, notable community votes, etc.)
 *   2. Give the raw data to an LLM together with the prompt below.
 *   3. Paste the LLM's output as a new const (e.g., APRIL_2026).
 *   4. Update the `currentSummary` export at the bottom of this file.
 *   5. Remove the previous month's constant (only keep the current one).
 *
 * ────────────────────────────────────────────────────────────────────────────
 * LLM PROMPT — copy everything between the ▼ markers and paste it into your
 * LLM along with the raw governance data for the month.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * ▼▼▼ START PROMPT ▼▼▼
 *
 * Generate a TypeScript object of type `MonthlyGovernanceSummary` from the
 * governance data I'll provide. Follow this schema exactly:
 *
 * ```ts
 * {
 *   month: string,        // Full month name, e.g. "February"
 *   year: number,         // e.g. 2026
 *
 *   // How many proposals were approved, rejected, and failed this month.
 *   outcomes: [
 *     { status: 'approved', count: <number> },
 *     { status: 'rejected', count: <number> },
 *     { status: 'failed',   count: <number> },
 *   ],
 *
 *   // Exactly 3 grouped categories summarising the month's key changes.
 *   // Each must use one of the allowed icons: 'network', 'protocol', 'community'.
 *   topChanges: [
 *     {
 *       icon: 'network',                // For infrastructure, rollouts, node ops
 *       title: string,                  // Short category name (≤ 50 chars)
 *       description: string,            // One-line summary of what happened (≤ 80 chars)
 *       highlights: [                   // 2–4 key numeric stats
 *         { value: <number>, label: string },
 *       ],
 *     },
 *     {
 *       icon: 'protocol',               // For core protocol / canister upgrades
 *       title: string,
 *       description: string,
 *       highlights: [ ... ],
 *     },
 *     {
 *       icon: 'community',              // For motions, SNS, DAO-related proposals
 *       title: string,
 *       description: string,
 *       highlights: [ ... ],
 *     },
 *   ],
 *
 *   // 3–6 notable community votes with their outcomes.
 *   // outcome must be 'passed' or 'rejected'.
 *   // label is a short human-readable status (e.g. "Passed", "Rejected", "Launch Approved").
 *   communityHighlights: [
 *     { title: string, outcome: 'passed' | 'rejected', label: string },
 *   ],
 * }
 * ```
 *
 * Rules:
 * - topChanges must have exactly 3 items, one per icon.
 * - Keep titles and descriptions concise.
 * - highlights.value must be a number, highlights.label a short text.
 * - communityHighlights should list the most notable votes (3–6 items).
 * - Output only the raw TypeScript object, no wrapper code.
 *
 * ▲▲▲ END PROMPT ▲▲▲
 */

const NOVEMBER_2026: MonthlyGovernanceSummary = {
  month: 'November',
  year: 2026,

  outcomes: [
    { status: 'approved', count: 425 },
    { status: 'rejected', count: 1 },
    { status: 'failed', count: 2 },
  ],

  topChanges: [
    {
      icon: 'network',
      title: 'Network operations & infrastructure',
      description: 'Swiss subnet 3zsyy deleted; subnet re2t4 recovered; zh2 data center retired',
      highlights: [
        { value: 299, label: 'rollouts completed' },
        { value: 11, label: 'GuestOS versions' },
        { value: 4, label: 'HostOS versions' },
        { value: 49, label: 'nodes replaced' },
      ],
    },
    {
      icon: 'protocol',
      title: 'Core protocol & app upgrades',
      description: 'Subnet splitting enabled; Internet Identity brought notifications to iOS',
      highlights: [
        { value: 14, label: 'protocol upgrades' },
        { value: 10, label: 'II upgrades' },
        { value: 1, label: 'NNS Dapp upgrade' },
      ],
    },
    {
      icon: 'community',
      title: 'Community governance',
      description: 'Nine Gen1 node providers renewed for 24 months; Menese Privacy SNS approved',
      highlights: [
        { value: 9, label: 'Gen1 providers renewed' },
        { value: 288, label: 'Gen1 nodes renewed' },
        { value: 1, label: 'SNS launch approved' },
      ],
    },
  ],

  communityHighlights: [
    {
      title: 'Gen1 node provider renewal: providers, node counts and a 24-month term',
      outcome: 'passed',
      label: 'Passed',
    },
    {
      title: 'Create an SNS DAO for the Menese privacy infrastructure',
      outcome: 'passed',
      label: 'Launch approved',
    },
    {
      title: 'Delete the rented Swiss subnet 3zsyy',
      outcome: 'passed',
      label: 'Passed',
    },
  ],
};

/** The currently displayed summary — update this reference each month */
export const currentSummary: MonthlyGovernanceSummary = NOVEMBER_2026;
