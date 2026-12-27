import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { App } from "./App";
import { readCommunityPreferences } from "./services/communityPreferences";

afterEach(() => { cleanup(); localStorage.clear(); });

it("opens the watchlist from Search and returns with Back", async () => {
  render(<App/>);
  fireEvent.click(screen.getByTestId("nav-tab-search"));
  await waitFor(() => expect(document.querySelector('[data-focus-id="search-trigger"]')).toHaveAttribute("data-focused", "true"));
  fireEvent.keyDown(window, { key: "ArrowDown", code: "ArrowDown" });
  fireEvent.keyUp(window, { key: "ArrowDown", code: "ArrowDown" });
  expect(document.querySelector('[data-focus-id="open-watchlist"]')).toHaveAttribute("data-focused", "true");
  fireEvent.keyDown(window, { key: "Enter", code: "Enter" });
  fireEvent.keyUp(window, { key: "Enter", code: "Enter" });
  expect(screen.getByTestId("watchlist-screen")).toBeInTheDocument();
  await waitFor(() => expect(document.querySelector('[data-focus-id="watchlist-title"]')).toHaveAttribute("data-focused", "true"));
  fireEvent.keyDown(window, { key: "Escape", code: "Escape" });
  fireEvent.keyUp(window, { key: "Escape", code: "Escape" });
  expect(screen.getByTestId("search-screen")).toBeInTheDocument();
});

it("saves accessibility, palette, weather and Hindi choices", () => {
  render(<App/>);
  fireEvent.click(screen.getByTestId("nav-tab-settings"));
  fireEvent.click(screen.getByTestId("settings-cat-display"));
  fireEvent.click(screen.getByRole("button", { name: "Ocean" }));
  fireEvent.click(screen.getByRole("button", { name: "Large" }));
  fireEvent.click(screen.getByRole("button", { name: "High contrast" }));
  fireEvent.click(screen.getByRole("button", { name: "°F" }));
  fireEvent.click(screen.getByRole("button", { name: "हिन्दी" }));
  expect(screen.getByTestId("rltv-root")).toHaveAttribute("data-high-contrast", "true");
  expect(screen.getByTestId("rltv-root")).toHaveAttribute("data-text-size", "large");
  expect(screen.getByTestId("nav-tab-home")).toHaveTextContent("होम");
  expect(readCommunityPreferences()).toMatchObject({
    palette: "ocean", textSize: "large", highContrast: true, weatherUnit: "F", language: "hi"
  });
});
