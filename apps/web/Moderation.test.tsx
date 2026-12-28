// @vitest-environment jsdom
import React from "react";
import { afterEach, expect, test, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { Moderation } from "./src/Moderation";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function response(
  data: unknown,
  status = 200,
  headers: Record<string, string> = {},
) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (key: string) => headers[key] ?? null },
    json: async () => ({ data }),
  };
}

test("report decision sends an authenticated request and updates the queue", async () => {
  let resolved = false;
  const report = {
    id: "9",
    target_type: "title",
    target_id: "12",
    reason: "spam",
    details: "Test report",
    state: "open",
    version: 1,
    created_at: "2026-01-01",
    reporter: "fan",
    target_summary: "Test title",
  };
  const send = vi.fn(async (url: string, options?: RequestInit) => {
    if (url === "/api/v1/session")
      return response({ member: { role: "admin" }, csrfToken: "csrf" });
    if (url === "/api/v1/admin/reports" && !options)
      return response(resolved ? [] : [report]);
    if (url === "/api/v1/admin/titles") return response([]);
    if (url === "/api/v1/admin/audit") return response([]);
    if (url === "/api/v1/admin/reports/9" && options?.method === "PATCH") {
      resolved = true;
      return response(null, 204);
    }
    throw Error(`Unexpected request ${url}`);
  });
  vi.stubGlobal("fetch", send);
  render(<Moderation />);
  await screen.findByText("Report:");
  expect(
    screen.getByText(
      /This reason will be saved with your action on this report/,
    ),
  ).toBeTruthy();
  fireEvent.click(
    await screen.findByRole("button", { name: "Dismiss report" }),
  );
  expect(await screen.findByRole("status")).toHaveProperty(
    "textContent",
    "Add a decision reason of at least three characters to report #9.",
  );
  fireEvent.change(screen.getByLabelText(/Decision reason for report #9/), {
    target: { value: "Not a violation" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Dismiss report" }));
  await screen.findByText("No open reports.");
  const call = send.mock.calls.find(
    ([url, options]) =>
      url === "/api/v1/admin/reports/9" && options?.method === "PATCH",
  );
  expect(call?.[1]?.headers).toMatchObject({ "X-CSRF-Token": "csrf" });
  expect(JSON.parse(String(call?.[1]?.body))).toEqual({
    decision: "dismiss",
    reason: "Not a violation",
    version: 1,
  });
});

test("a moderation notice disappears after five seconds and repeated notices restart the timer", async () => {
  const report = {
    id: "9",
    target_type: "title",
    target_id: "12",
    reason: "spam",
    details: "Test report",
    state: "open",
    version: 1,
    created_at: "2026-01-01",
    reporter: "fan",
    target_summary: "Test title",
  };
  vi.stubGlobal("fetch", async (url: string) => {
    if (url === "/api/v1/session")
      return response({ member: { role: "admin" }, csrfToken: "csrf" });
    if (url === "/api/v1/admin/reports") return response([report]);
    if (url === "/api/v1/admin/titles" || url === "/api/v1/admin/audit")
      return response([]);
    throw Error(`Unexpected request ${url}`);
  });
  render(<Moderation />);
  const button = await screen.findByRole("button", { name: "Dismiss report" });
  vi.useFakeTimers();
  fireEvent.click(button);
  await act(async () => {});
  expect(
    screen.getByText(
      "Add a decision reason of at least three characters to report #9.",
    ),
  ).toBeTruthy();
  act(() => vi.advanceTimersByTime(3000));
  fireEvent.click(button);
  await act(async () => {});
  act(() => vi.advanceTimersByTime(2000));
  expect(
    screen.getByText(
      "Add a decision reason of at least three characters to report #9.",
    ),
  ).toBeTruthy();
  act(() => vi.advanceTimersByTime(3000));
  expect(
    screen.queryByText(
      "Add a decision reason of at least three characters to report #9.",
    ),
  ).toBeNull();
});

test("a report cannot use another report's decision reason", async () => {
  const reports = [
    {
      id: "9",
      target_type: "title",
      target_id: "12",
      reason: "spam",
      details: "",
      state: "open",
      version: 1,
      created_at: "2026-01-01",
      reporter: "fan",
      target_summary: "First title",
    },
    {
      id: "10",
      target_type: "title",
      target_id: "13",
      reason: "spam",
      details: "",
      state: "open",
      version: 1,
      created_at: "2026-01-01",
      reporter: "fan",
      target_summary: "Second title",
    },
  ];
  const send = vi.fn(async (url: string, options?: RequestInit) => {
    if (url === "/api/v1/session")
      return response({ member: { role: "admin" }, csrfToken: "csrf" });
    if (url === "/api/v1/admin/reports") return response(reports);
    if (url === "/api/v1/admin/titles" || url === "/api/v1/admin/audit")
      return response([]);
    if (url === "/api/v1/admin/reports/9" && options?.method === "PATCH")
      return response(null, 204);
    throw Error(`Unexpected request ${url}`);
  });
  vi.stubGlobal("fetch", send);
  render(<Moderation />);
  await screen.findByLabelText(/Decision reason for report #10/);
  fireEvent.change(screen.getByLabelText(/Decision reason for report #9/), {
    target: { value: "Not a violation" },
  });
  fireEvent.click(screen.getAllByRole("button", { name: "Dismiss report" })[1]);
  await screen.findByText(
    "Add a decision reason of at least three characters to report #10.",
  );
  expect(
    send.mock.calls.some(([url]) => url === "/api/v1/admin/reports/10"),
  ).toBe(false);
  fireEvent.click(screen.getAllByRole("button", { name: "Dismiss report" })[0]);
  await waitFor(() =>
    expect(
      send.mock.calls.some(([url]) => url === "/api/v1/admin/reports/9"),
    ).toBe(true),
  );
});

test("approval uses the reason entered on that title", async () => {
  const titles = [
    {
      id: "21",
      name: "First title",
      release_year: 2020,
      format: "movie",
      classifications: [],
      synopsis: "",
      verification: "unverified",
      version: 1,
    },
    {
      id: "22",
      name: "Second title",
      release_year: 2021,
      format: "movie",
      classifications: [],
      synopsis: "",
      verification: "unverified",
      version: 1,
    },
  ];
  const send = vi.fn(async (url: string, options?: RequestInit) => {
    if (url === "/api/v1/session")
      return response({ member: { role: "admin" }, csrfToken: "csrf" });
    if (url === "/api/v1/admin/titles") return response(titles);
    if (url === "/api/v1/admin/reports" || url === "/api/v1/admin/audit")
      return response([]);
    if (url === "/api/v1/admin/titles/21" && options?.method === "PATCH")
      return response({ id: "21", version: 2, verification: "verified" });
    throw Error(`Unexpected request ${url}`);
  });
  vi.stubGlobal("fetch", send);
  render(<Moderation />);
  await screen.findByLabelText(/Decision reason for title #22/);
  fireEvent.change(screen.getByLabelText(/Decision reason for title #21/), {
    target: { value: "Metadata verified" },
  });
  fireEvent.click(screen.getAllByRole("button", { name: "Approve title" })[1]);
  await screen.findByText(
    "Add an approval reason of at least three characters to title #22.",
  );
  expect(
    send.mock.calls.some(([url]) => url === "/api/v1/admin/titles/22"),
  ).toBe(false);
  fireEvent.click(screen.getAllByRole("button", { name: "Approve title" })[0]);
  await waitFor(() =>
    expect(
      send.mock.calls.some(([url]) => url === "/api/v1/admin/titles/21"),
    ).toBe(true),
  );
  const call = send.mock.calls.find(
    ([url]) => url === "/api/v1/admin/titles/21",
  );
  expect(JSON.parse(String(call?.[1]?.body)).reason).toBe("Metadata verified");
});

test("verified title can be loaded and corrected", async () => {
  const title = {
    id: "42",
    name: "Old name",
    release_year: 2020,
    format: "movie",
    classifications: [],
    synopsis: "Old synopsis",
    verification: "verified",
    version: 4,
  };
  const send = vi.fn(async (url: string, options?: RequestInit) => {
    if (url === "/api/v1/session")
      return response({ member: { role: "admin" }, csrfToken: "csrf" });
    if (
      url === "/api/v1/admin/reports" ||
      url === "/api/v1/admin/titles" ||
      url === "/api/v1/admin/audit"
    )
      return response([]);
    if (url === "/api/v1/admin/titles/42" && options?.method === "PATCH") {
      title.name = "Corrected name";
      title.version++;
      return response({
        id: "42",
        version: title.version,
        verification: "verified",
      });
    }
    if (url === "/api/v1/admin/titles/42") return response(title);
    throw Error(`Unexpected request ${url}`);
  });
  vi.stubGlobal("fetch", send);
  render(<Moderation />);
  await screen.findByText("No unverified titles.");
  fireEvent.change(screen.getByLabelText("Title ID"), {
    target: { value: "42" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Load title" }));
  await screen.findByText(/Old name/);
  fireEvent.click(screen.getByRole("button", { name: "Correct details" }));
  fireEvent.change(screen.getByLabelText("Correct title"), {
    target: { value: "Corrected name" },
  });
  fireEvent.change(screen.getByLabelText(/Decision reason for title #42/), {
    target: { value: "Fixed spelling" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save correction" }));
  const confirmation = await screen.findByText(
    "Corrected name: correction saved.",
  );
  expect(
    confirmation.closest("section")?.querySelector("h2")?.textContent,
  ).toBe("Correct any title");
  expect(screen.queryByRole("button", { name: "Save correction" })).toBeNull();
  expect(screen.queryByText(/Old name/)).toBeNull();
  expect((screen.getByLabelText("Title ID") as HTMLInputElement).value).toBe(
    "",
  );
  const call = send.mock.calls.find(
    ([url, options]) =>
      url === "/api/v1/admin/titles/42" && options?.method === "PATCH",
  );
  expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({
    name: "Corrected name",
    version: 4,
    reason: "Fixed spelling",
  });
});

test("merge requires a deliberate selection for every review conflict", async () => {
  const send = vi.fn(async (url: string) => {
    if (url === "/api/v1/session")
      return response({ member: { role: "admin" }, csrfToken: "csrf" });
    if (
      url === "/api/v1/admin/reports" ||
      url === "/api/v1/admin/titles" ||
      url === "/api/v1/admin/audit"
    )
      return response([]);
    if (url === "/api/v1/admin/merges/preview")
      return response(
        {
          conflicts: [
            { memberId: "8", sourceReviewId: "5", destinationReviewId: "6" },
          ],
        },
        200,
        { ETag: '"preview"' },
      );
    if (url === "/api/v1/admin/merges")
      return response({ canonicalTitleId: "2" });
    throw Error(`Unexpected request ${url}`);
  });
  vi.stubGlobal("fetch", send);
  render(<Moderation />);
  await screen.findByText("No open reports.");
  fireEvent.change(screen.getByLabelText("Source title ID"), {
    target: { value: "1" },
  });
  fireEvent.change(screen.getByLabelText("Destination title ID"), {
    target: { value: "2" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Preview merge" }));
  const apply = await screen.findByRole("button", { name: "Apply merge" });
  expect(apply.hasAttribute("disabled")).toBe(true);
  fireEvent.change(screen.getByLabelText(/Member 8: keep/), {
    target: { value: "source" },
  });
  fireEvent.change(screen.getByLabelText(/Merge reason for titles/), {
    target: { value: "Same title" },
  });
  await waitFor(() => expect(apply.hasAttribute("disabled")).toBe(false));
  fireEvent.click(apply);
  await screen.findByText(/Titles merged/);
  expect(screen.queryByRole("button", { name: "Apply merge" })).toBeNull();
  expect(
    (screen.getByLabelText("Source title ID") as HTMLInputElement).value,
  ).toBe("");
  expect(
    (screen.getByLabelText("Destination title ID") as HTMLInputElement).value,
  ).toBe("");
  const call = send.mock.calls.find(([url]) => url === "/api/v1/admin/merges");
  expect(JSON.parse(String(call?.[1]?.body)).resolutions).toEqual([
    { memberId: "8", keep: "source" },
  ]);
});

test("a suspended member can be loaded and reactivated", async () => {
  const member = {
    id: "7",
    username: "fan",
    role: "member",
    state: "suspended",
    version: 3,
    ratings: 2,
    open_reports: 1,
  };
  const send = vi.fn(async (url: string, options?: RequestInit) => {
    if (url === "/api/v1/session")
      return response({ member: { role: "admin" }, csrfToken: "csrf" });
    if (
      url === "/api/v1/admin/reports" ||
      url === "/api/v1/admin/titles" ||
      url === "/api/v1/admin/audit"
    )
      return response([]);
    if (url === "/api/v1/admin/members/7/status" && options?.method === "PUT") {
      member.state = "active";
      member.version++;
      return response(null, 204);
    }
    if (url === "/api/v1/admin/members/7") return response(member);
    throw Error(`Unexpected request ${url}`);
  });
  vi.stubGlobal("fetch", send);
  render(<Moderation />);
  await screen.findByText("No open reports.");
  fireEvent.change(screen.getByLabelText("Member ID"), {
    target: { value: "7" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Load member" }));
  await screen.findByText(/Current status: suspended/);
  fireEvent.change(screen.getByLabelText("Decision reason for member #7"), {
    target: { value: "Appeal accepted" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Reactivate member" }));
  await screen.findByText("fan: account reactivated.");
  expect(screen.queryByText(/Current status:/)).toBeNull();
  expect((screen.getByLabelText("Member ID") as HTMLInputElement).value).toBe(
    "",
  );
  const call = send.mock.calls.find(
    ([url, options]) =>
      url === "/api/v1/admin/members/7/status" && options?.method === "PUT",
  );
  expect(JSON.parse(String(call?.[1]?.body))).toEqual({
    state: "active",
    version: 3,
    reason: "Appeal accepted",
  });
});

test("a saved review decision closes the loaded review", async () => {
  const review = {
    id: "15",
    title_id: "3",
    title_name: "Example film",
    username: "fan",
    score: 60,
    body: "Needs moderation",
    spoiler: false,
    state: "active",
    version: 2,
  };
  const send = vi.fn(async (url: string, options?: RequestInit) => {
    if (url === "/api/v1/session")
      return response({ member: { role: "admin" }, csrfToken: "csrf" });
    if (
      url === "/api/v1/admin/reports" ||
      url === "/api/v1/admin/titles" ||
      url === "/api/v1/admin/audit"
    )
      return response([]);
    if (url === "/api/v1/admin/reviews/15") return response(review);
    if (
      url === "/api/v1/admin/reviews/15/status" &&
      options?.method === "PATCH"
    )
      return response(null, 204);
    throw Error(`Unexpected request ${url}`);
  });
  vi.stubGlobal("fetch", send);
  render(<Moderation />);
  await screen.findByText("No open reports.");
  fireEvent.change(screen.getByLabelText("Review ID"), {
    target: { value: "15" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Load review" }));
  await screen.findByText("Needs moderation");
  fireEvent.change(screen.getByLabelText("Decision reason for review #15"), {
    target: { value: "Policy violation" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Remove review" }));
  const confirmation = await screen.findByText("Example film: review removed.");
  expect(
    confirmation.closest("section")?.querySelector("h2")?.textContent,
  ).toBe("Restore or remove a review");
  expect(screen.queryByText("Needs moderation")).toBeNull();
  expect((screen.getByLabelText("Review ID") as HTMLInputElement).value).toBe(
    "",
  );
  const call = send.mock.calls.find(
    ([url]) => url === "/api/v1/admin/reviews/15/status",
  );
  expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({
    state: "removed",
    reason: "Policy violation",
    version: 2,
  });
});

test("audit history paginates and requires confirmation before deletion", async () => {
  let records = Array.from({ length: 12 }, (_, index) => ({
    id: String(12 - index),
    action: "correct",
    reason: `Correction ${12 - index}`,
    target_type: "title",
    created_at: "2026-01-01T00:00:00Z",
    administrator: "admin",
  }));
  const send = vi.fn(async (url: string, options?: RequestInit) => {
    if (url === "/api/v1/session")
      return response({ member: { role: "admin" }, csrfToken: "csrf" });
    if (url === "/api/v1/admin/reports" || url === "/api/v1/admin/titles")
      return response([]);
    if (url.startsWith("/api/v1/admin/audit") && options?.method === "DELETE") {
      if (url === "/api/v1/admin/audit") {
        const deletedCount = records.length;
        records = [];
        return response({ deletedCount });
      }
      const id = url.split("/").at(-1);
      records = records.filter((entry) => entry.id !== id);
      return response(null, 204);
    }
    if (url.startsWith("/api/v1/admin/audit")) {
      const requested = Number(
        new URL(url, "http://local.test").searchParams.get("page") || 1,
      );
      const totalPages = Math.max(1, Math.ceil(records.length / 5));
      const page = Math.min(requested, totalPages);
      return {
        ok: true,
        json: async () => ({
          data: records.slice((page - 1) * 5, page * 5),
          pagination: { page, pageSize: 5, total: records.length, totalPages },
        }),
      };
    }
    throw Error(`Unexpected request ${url}`);
  });
  vi.stubGlobal("fetch", send);
  render(<Moderation />);
  await screen.findByText("12 records · Page 1 of 3");
  expect(
    screen.getAllByRole("button", { name: "Delete this record" }),
  ).toHaveLength(5);
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  await screen.findByText("12 records · Page 2 of 3");
  fireEvent.click(
    screen.getAllByRole("button", { name: "Delete this record" })[0],
  );
  expect(screen.getByRole("alertdialog").textContent).toContain(
    "audit record #7",
  );
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(
    send.mock.calls.some(([, options]) => options?.method === "DELETE"),
  ).toBe(false);
  fireEvent.click(
    screen.getAllByRole("button", { name: "Delete this record" })[0],
  );
  fireEvent.click(screen.getByRole("button", { name: "Yes, delete record" }));
  await screen.findByText("11 records · Page 2 of 3");
  const single = send.mock.calls.find(
    ([url, options]) =>
      url === "/api/v1/admin/audit/7" && options?.method === "DELETE",
  );
  expect(JSON.parse(String(single?.[1]?.body))).toEqual({
    confirmation: "DELETE AUDIT RECORD",
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Delete all audit records" }),
  );
  expect(screen.getByRole("alertdialog").textContent).toContain(
    "permanently clears every audit record from the database",
  );
  fireEvent.click(screen.getByRole("button", { name: "Yes, delete all" }));
  await screen.findByText("No audit records.");
  const all = send.mock.calls.find(
    ([url, options]) =>
      url === "/api/v1/admin/audit" && options?.method === "DELETE",
  );
  expect(JSON.parse(String(all?.[1]?.body))).toEqual({
    confirmation: "DELETE ALL AUDIT RECORDS",
  });
});

test("similar title suggestions can populate merge and be dismissed", async () => {
  let visible = true;
  const pair = {
    first_id: "11",
    first_name: "Example Film",
    second_id: "12",
    second_name: "Example Films",
    release_year: 2024,
    format: "movie",
    similarity_percent: 88,
  };
  const send = vi.fn(async (url: string, options?: RequestInit) => {
    if (url === "/api/v1/session")
      return response({ member: { role: "admin" }, csrfToken: "csrf" });
    if (
      url === "/api/v1/admin/reports" ||
      url === "/api/v1/admin/titles" ||
      url === "/api/v1/admin/audit"
    )
      return response([]);
    if (url === "/api/v1/admin/similar-titles")
      return response(visible ? [pair] : []);
    if (
      url === "/api/v1/admin/similar-titles/dismiss" &&
      options?.method === "POST"
    ) {
      visible = false;
      return response(null, 204);
    }
    throw Error(`Unexpected request ${url}`);
  });
  vi.stubGlobal("fetch", send);
  render(<Moderation />);
  await screen.findByText(/88% name similarity/);
  fireEvent.click(screen.getByRole("button", { name: "Review merge" }));
  expect(
    (screen.getByLabelText("Source title ID") as HTMLInputElement).value,
  ).toBe("12");
  expect(
    (screen.getByLabelText("Destination title ID") as HTMLInputElement).value,
  ).toBe("11");
  fireEvent.click(screen.getByRole("button", { name: "These are different" }));
  await screen.findByText("No possible duplicates to review.");
  const request = send.mock.calls.find(
    ([url]) => url === "/api/v1/admin/similar-titles/dismiss",
  );
  expect(JSON.parse(String(request?.[1]?.body))).toEqual({
    firstId: "11",
    secondId: "12",
  });
});
