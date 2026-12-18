import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { systemBridge as bridge, type OTAStatusReport } from "../services/systemBridge";
import { SoftwareUpdates } from "./SoftwareUpdates";

const offer: OTAStatusReport = {
  status:"update_available", channel:"beta", availableChannels:["stable","beta","development"],
  autoCheck:true, lastCheckedAt:null, serverStatus:"online", serverUrl:"https://updates.example",
  currentVersion:"1.5.1-beta17", latestVersion:"1.5.1-beta18", updateAvailable:true,
  releaseNotes:"New browser\nNew controls", releaseDate:"2026-12-18", releaseName:"Beta 18",
  rebootRequired:true, totalBytes:10485760, downloaded:false, downloadProgress:0,
  installProgress:0, lastError:null, history:[], rollbackVersions:["1.5.1-beta16"]
};
const click = (action:string) => fireEvent.click(screen.getByTestId("ota-btn-" + action));
async function show(report = offer) {
  vi.spyOn(bridge, "fetchOtaStatus").mockResolvedValue(report);
  await act(async () => { render(<SoftwareUpdates/>); });
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("Software Updates", () => {
  it("opens with readable notes and requires separate OK confirmations for install and restart", async () => {
    await show();
    expect(screen.getByTestId("ota-release-notes-box")).toHaveTextContent("New browser New controls");
    click("history");
    expect(screen.getByTestId("ota-history")).toBeVisible();
    click("notes");
    const downloaded = { ...offer, downloaded:true, downloadProgress:100 };
    const download = vi.spyOn(bridge, "downloadOtaUpdate").mockResolvedValue({ok:true, ota:downloaded});
    const install = vi.spyOn(bridge, "installOtaUpdate").mockResolvedValue({ok:true,
      ota:{...downloaded,status:"restart_required",pendingRebootVersion:offer.latestVersion}});
    const restart = vi.spyOn(bridge, "restartAfterUpdate").mockResolvedValue(true);
    click("download");
    click("download");
    await screen.findByTestId("ota-btn-install");
    expect(download).toHaveBeenCalledTimes(1);
    click("install");
    expect(install).not.toHaveBeenCalled();
    fireEvent.keyDown(window, {key:"ArrowDown"});
    click("install");
    expect(install).not.toHaveBeenCalled();
    click("install");
    await screen.findByTestId("ota-btn-restart");
    expect(install).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("ota-channel-beta")).toBeDisabled();
    click("restart");
    expect(restart).not.toHaveBeenCalled();
    await act(async () => click("restart"));
    expect(restart).toHaveBeenCalledTimes(1);
  });

  it("offers resume, keeps failed transfers recoverable and shows progress while busy", async () => {
    await show({...offer, status:"failed", downloadedBytes:1000, lastError:"Interrupted"});
    expect(screen.getByTestId("ota-btn-download")).toHaveTextContent("Resume");
    vi.spyOn(bridge,"downloadOtaUpdate").mockResolvedValue({ok:false, message:"Offline",
      ota:{...offer,status:"failed",downloadedBytes:1000}});
    click("download");
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Offline"));
    expect(screen.getByTestId("ota-btn-download")).toHaveAttribute("aria-disabled","false");
    vi.mocked(bridge.downloadOtaUpdate).mockResolvedValue({ok:true,ota:{...offer,status:"downloading",downloadProgress:28}});
    click("download");
    expect(await screen.findByRole("progressbar")).toHaveAttribute("value","28");
    expect(screen.getByTestId("ota-btn-download")).toHaveAttribute("aria-disabled","true");
  });

  it("checks the new channel, toggles auto-check, and never auto-installs", async () => {
    await show();
    const stable: OTAStatusReport = {...offer,channel:"stable",releaseName:"Stable",releaseNotes:"Stable notes",
      updateAvailable:false,status:"up_to_date"};
    const save = vi.spyOn(bridge,"updateOtaConfig").mockResolvedValueOnce({ok:true,ota:stable})
      .mockResolvedValueOnce({ok:true,ota:{...stable,autoCheck:false}});
    const check = vi.spyOn(bridge,"checkOtaUpdates").mockResolvedValue({ok:true,ota:stable});
    fireEvent.click(screen.getByTestId("ota-channel-stable"));
    await screen.findByText("Stable notes");
    expect(check).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("ota-btn-install")).toBeNull();
    click("autocheck");
    await waitFor(() => expect(screen.getByTestId("ota-btn-autocheck")).toHaveAttribute("aria-pressed","false"));
    expect(save).toHaveBeenLastCalledWith({autoCheck:false});
  });

  it("restores only a confirmed snapshot and reports errors", async () => {
    await show();
    const restore = vi.spyOn(bridge,"rollbackOta").mockResolvedValue({ok:false, message:"Snapshot unavailable",ota:offer});
    click("restore");
    expect(restore).not.toHaveBeenCalled();
    click("restore");
    expect(await screen.findByRole("alert")).toHaveTextContent("Snapshot unavailable");
    expect(restore).toHaveBeenCalledWith("1.5.1-beta16");
  });
});
