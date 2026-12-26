import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  cleanGuestId: vi.fn(),
  resolveVoterKey: vi.fn(),
  getTallies: vi.fn(),
  getResultsUrls: vi.fn(),
  reportClosedPolls: vi.fn(),
  pruneRetiredPollNotifications: vi.fn(),
  scheduleNotificationCutoffSweep: vi.fn(),
  scheduleNotificationRetractions: vi.fn(),
  getUserNotifications: vi.fn(),
  getFeedbackBadgeStats: vi.fn(),
  scheduleFeedbackSync: vi.fn(),
  pollState: { retireAll: false },
}));

vi.mock("@/lib/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/auth-limiter", () => ({ trustedIp: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({
  isRateLimited: vi.fn(),
  recordRateLimit: vi.fn(),
}));
vi.mock("@/lib/polls", () => ({
  POLLS: [{ id: "retired-poll" }, { id: "live-poll" }],
  isPollRetired: (poll: { id: string }) =>
    mocks.pollState.retireAll || poll.id === "retired-poll",
}));
vi.mock("@/lib/poll-votes", () => ({
  castVote: vi.fn(),
  cleanGuestId: mocks.cleanGuestId,
  getTallies: mocks.getTallies,
  resolveVoterKey: mocks.resolveVoterKey,
}));
vi.mock("@/lib/poll-results", () => ({
  getResultsUrls: mocks.getResultsUrls,
  pruneRetiredPollNotifications: mocks.pruneRetiredPollNotifications,
  reportClosedPolls: mocks.reportClosedPolls,
}));
vi.mock("@/lib/notification-sweeps", () => ({
  scheduleNotificationCutoffSweep: mocks.scheduleNotificationCutoffSweep,
  scheduleNotificationRetractions: mocks.scheduleNotificationRetractions,
  scheduleFeedbackSync: mocks.scheduleFeedbackSync,
}));
vi.mock("@/lib/notifications-api", () => ({
  deleteNotifications: vi.fn(),
  getUserNotifications: mocks.getUserNotifications,
  markNotificationsRead: vi.fn(),
  pushNotificationBackup: vi.fn(),
}));
vi.mock("@/lib/feedback-resolved", () => ({
  getFeedbackBadgeStats: mocks.getFeedbackBadgeStats,
}));

import { GET as getNotifications } from "@/app/api/notifications/route";
import { GET as getPolls } from "@/app/api/polls/route";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.pollState.retireAll = false;
  mocks.auth.mockResolvedValue(null);
  mocks.cleanGuestId.mockReturnValue("guest-1");
  mocks.resolveVoterKey.mockReturnValue("guest:guest-1");
  mocks.getResultsUrls.mockResolvedValue({});
  mocks.getTallies.mockResolvedValue([
    { pollId: "live-poll", retired: false, options: [], totalVotes: 0, myVote: null },
  ]);
  mocks.reportClosedPolls.mockResolvedValue(undefined);
  mocks.pruneRetiredPollNotifications.mockResolvedValue(0);
  mocks.scheduleNotificationCutoffSweep.mockResolvedValue(undefined);
  mocks.scheduleNotificationRetractions.mockResolvedValue(undefined);
  mocks.getUserNotifications.mockResolvedValue({ notifications: [], lastUpdated: null });
  mocks.getFeedbackBadgeStats.mockResolvedValue({ resolved: 0, pending: 0 });
});

describe("GET /api/polls housekeeping gate", () => {
  it("answers from authored polls with no auth, sweep or database work when all polls are retired", async () => {
    mocks.pollState.retireAll = true;
    const response = await getPolls(
      new Request("https://rocourse.dev/api/polls?guestId=guest-1")
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      polls: [],
      retiredPollIds: ["retired-poll", "live-poll"],
    });
    expect(mocks.auth).not.toHaveBeenCalled();
    expect(mocks.cleanGuestId).not.toHaveBeenCalled();
    expect(mocks.resolveVoterKey).not.toHaveBeenCalled();
    expect(mocks.scheduleNotificationCutoffSweep).not.toHaveBeenCalled();
    expect(mocks.scheduleNotificationRetractions).not.toHaveBeenCalled();
    expect(mocks.reportClosedPolls).not.toHaveBeenCalled();
    expect(mocks.pruneRetiredPollNotifications).not.toHaveBeenCalled();
    expect(mocks.getResultsUrls).not.toHaveBeenCalled();
    expect(mocks.getTallies).not.toHaveBeenCalled();
  });

  it("still runs the close sweep and tally when a poll is live", async () => {
    const response = await getPolls(
      new Request("https://rocourse.dev/api/polls?guestId=guest-1")
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.retiredPollIds).toEqual(["retired-poll"]);
    expect(body.polls).toHaveLength(1);
    expect(mocks.auth).toHaveBeenCalledTimes(1);
    expect(mocks.scheduleNotificationCutoffSweep).toHaveBeenCalledTimes(1);
    expect(mocks.scheduleNotificationRetractions).toHaveBeenCalledTimes(1);
    expect(mocks.reportClosedPolls).toHaveBeenCalledTimes(1);
    expect(mocks.pruneRetiredPollNotifications).toHaveBeenCalledTimes(1);
    expect(mocks.getResultsUrls).toHaveBeenCalledWith(["live-poll"]);
    expect(mocks.getTallies).toHaveBeenCalledTimes(1);
  });
});

describe("GET /api/notifications housekeeping gate", () => {
  beforeEach(() => {
    mocks.auth.mockResolvedValue({ user: { id: "u1" } });
  });

  it("does no sweep work when the learner has no open feedback ticket", async () => {
    mocks.getFeedbackBadgeStats.mockResolvedValue({ resolved: 2, pending: 0 });
    mocks.getUserNotifications.mockResolvedValue({
      notifications: [
        {
          id: "update:keep",
          type: "update",
          title: "Keep",
          body: null,
          link: null,
          createdAt: "2026-12-20T00:00:00.000Z",
          read: false,
        },
        {
          id: "poll:2026-09-27-next-feature",
          type: "update",
          title: "Retracted",
          body: null,
          link: null,
          createdAt: "2026-12-19T00:00:00.000Z",
          read: false,
        },
      ],
      lastUpdated: "2026-12-20T00:00:00.000Z",
    });

    const response = await getNotifications();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.notifications.map((n: { id: string }) => n.id)).toEqual(["update:keep"]);
    expect(body.badgeStats).toEqual({ feedbackResolved: 2 });
    expect(mocks.scheduleFeedbackSync).not.toHaveBeenCalled();
  });

  it("schedules the GitHub feedback sync only when a ticket is open", async () => {
    mocks.getFeedbackBadgeStats.mockResolvedValue({ resolved: 1, pending: 2 });
    const response = await getNotifications();
    expect(response.status).toBe(200);
    expect((await response.json()).badgeStats).toEqual({ feedbackResolved: 1 });
    expect(mocks.scheduleFeedbackSync).toHaveBeenCalledTimes(1);
    expect(mocks.scheduleFeedbackSync).toHaveBeenCalledWith("u1");
  });
});
