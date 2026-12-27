import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { WatchlistScreen } from "./WatchlistScreen";
import { v11Bridge, WatchlistItem } from "../services/v11Bridge";

const item = { id: "1", title: "Example", provider: "YouTube", appId: "youtube",
  notes: "", completed: false } as WatchlistItem;
afterEach(() => vi.restoreAllMocks());

it("adds a title through the remote text editor and refreshes", async () => {
  const add = vi.spyOn(v11Bridge, "addWatchlist").mockResolvedValue({ ok: true });
  const refresh = vi.fn();
  render(<WatchlistScreen items={[]} language="en" onEditText={(_, __, commit) => commit("A film")}
    onOpen={vi.fn()} onRefresh={refresh} onToast={vi.fn()}/>);
  expect(screen.getByRole("button", { name: /Add/ })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: /Title/ }));
  fireEvent.click(screen.getByRole("button", { name: "Add" }));
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  expect(add).toHaveBeenCalledWith({ title: "A film", notes: "", provider: "YouTube", appId: "youtube" });
});

it("filters and marks watched titles", async () => {
  const update = vi.spyOn(v11Bridge, "updateWatchlist").mockResolvedValue({ ok: true });
  const refresh = vi.fn();
  render(<WatchlistScreen items={[item, { ...item, id: "2", title: "Finished", completed: true }]}
    language="en" onEditText={vi.fn()} onOpen={vi.fn()} onRefresh={refresh} onToast={vi.fn()}/>);
  expect(screen.queryByText("Finished")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Watched" }));
  expect(screen.getByText("Finished")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Mark unwatched" }));
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  expect(update).toHaveBeenCalledWith("2", { completed: false });
});

it("keeps a draft when the backend rejects it", async () => {
  vi.spyOn(v11Bridge, "addWatchlist").mockResolvedValue({ ok: false, message: "Unavailable" });
  const toast = vi.fn();
  const refresh = vi.fn();
  render(<WatchlistScreen items={[]} language="en" onEditText={(_, __, commit) => commit("Draft")}
    onOpen={vi.fn()} onRefresh={refresh} onToast={toast}/>);
  fireEvent.click(screen.getByRole("button", { name: /Title/ }));
  fireEvent.click(screen.getByRole("button", { name: "Add" }));
  await waitFor(() => expect(toast).toHaveBeenCalledWith("Unavailable"));
  expect(screen.getByRole("button", { name: /Draft/ })).toBeInTheDocument();
  expect(refresh).not.toHaveBeenCalled();
});
