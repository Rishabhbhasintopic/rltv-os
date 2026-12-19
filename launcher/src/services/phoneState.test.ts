import { describe, expect, it } from "vitest";
import { PhoneState, transition } from "./phoneState";
import { PhoneSnapshot } from "./v11Bridge";

const boot: PhoneState = {phase:"INITIALIZING", invite:null};
function update(state: PhoneState, count = 0, flags: Partial<PhoneSnapshot["presence"]> = {}) {
  const devices = Array.from({length:count}, (_, i) => ({number:i+1, id:String(i)}));
  return transition(state, {type:"snapshot", data:{ok:true, name:"TV", ttl:120, url:"example",
    presence:{devices,pending:false,lost:false,failed:false,...flags}}});
}

describe("Phone Remote capsule", () => {
  it("requires confirmed presence and settles only a live success", () => {
    const start = update(boot);
    expect(start.phase).toBe("DISCONNECTED");
    const attempt = update(start, 0, {pending:true});
    expect(attempt.phase).toBe("CONNECTING");
    const failed = update(attempt, 0, {failed:true});
    expect(failed.phase).toBe("CONNECTION_FAILED");
    expect(failed.invite).toBeTruthy();
    const success = update(failed, 1);
    expect(success.phase).toBe("CONNECTED_SUCCESS");
    expect(transition(success, {type:"settle"}).phase).toBe("CONNECTED_IDLE");
    const gone = update(success);
    expect(transition(gone, {type:"settle"})).toBe(gone);
  });
  it("does not flash on startup, refresh, duplicate events or a second tab", () => {
    const first = update(boot, 1);
    expect(first.phase).toBe("CONNECTED_IDLE");
    const second = update(first, 2);
    expect(update(second, 1, {lost:true}).phase).toBe("CONNECTED_IDLE");
    const lost = update(first, 0, {lost:true});
    expect(lost.phase).toBe("RECONNECTING");
    expect(update(lost, 1).phase).toBe("CONNECTED_IDLE");
    expect(update(lost).phase).toBe("DISCONNECTED");
    expect(update(first).phase).toBe("DISCONNECTED");
  });
  it("drops old codes on LAN or service changes, including rapid state changes", () => {
    let s = update(boot);
    for (let i=0; i<40; i++) s = update(update(s,1));
    expect(s.phase).toBe("DISCONNECTED");
    expect(transition(s,{type:"network"})).toEqual({phase:"NETWORK_UNAVAILABLE",invite:null});
    expect(transition(s,{type:"service"})).toEqual({phase:"SERVICE_UNAVAILABLE",invite:null});
    expect(transition(s,{type:"invalidate"})).toEqual(boot);
  });
});
