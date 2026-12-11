import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/funnel/activity/route";
import { getUserSession } from "@/lib/auth";
import { trackFunnelEvent } from "@/lib/funnel-db";

vi.mock("@/lib/auth", () => ({ getUserSession: vi.fn() }));
vi.mock("@/lib/funnel-db", () => ({ trackFunnelEvent: vi.fn() }));

describe("checkout activity tracking", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getUserSession).mockResolvedValue({
      id: "user-1",
      email: "buyer@example.com",
      organizationId: "org-1",
    } as Awaited<ReturnType<typeof getUserSession>>);
  });

  it("persists the Brick ready signal for the authenticated organization", async () => {
    const req = new Request("http://localhost/api/funnel/activity", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event: "checkout:brick_ready", data: { plan: "EMPRESARIAL" } }),
    });

    await POST(req as Parameters<typeof POST>[0]);

    expect(trackFunnelEvent).toHaveBeenCalledWith(expect.objectContaining({
      event: "checkout:brick_ready",
      organizationId: "org-1",
      email: "buyer@example.com",
    }));
  });
});
