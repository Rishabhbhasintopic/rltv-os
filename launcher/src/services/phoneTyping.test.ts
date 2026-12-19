import { describe, expect, it, vi, afterEach } from "vitest";
import { listenForTyping } from "./phoneTyping";
import { systemBridge } from "./systemBridge";
import { v11Bridge } from "./v11Bridge";

const message = {type:"PHONE_EDIT", launcher:true, ticket:"a".repeat(32)};
const edit = {receipt:"valid", op:"insert" as const, text:"movie"};

function setup(apply?: () => void) {
  const on = vi.spyOn(systemBridge,"onRawMessage");
  const ack = vi.spyOn(v11Bridge,"finishPhoneEdit").mockResolvedValue(null);
  const take = vi.spyOn(v11Bridge,"takePhoneEdit").mockResolvedValue(edit);
  const close = listenForTyping(apply);
  const send = () => on.mock.calls[0][0](message);
  return {ack,take,close,send};
}

afterEach(() => {vi.restoreAllMocks(); document.body.replaceChildren()});

describe("Phone keyboard", () => {
  it("replaces just the selection and confirms the edit", async () => {
    const a = document.createElement("input");
    document.body.append(a);
    a.value = "old title"; a.focus(); a.setSelectionRange(0,3);
    const {send,close,ack} = setup();
    await send();
    expect(a.value).toBe("movie title");
    expect(a.selectionStart).toBe(5);
    expect(ack).toHaveBeenCalledWith(message.ticket,edit.receipt,true);
    close();
  });
  it("does not type into a field that gains focus mid-request", async () => {
    const a = document.createElement("input"), b = document.createElement("input");
    document.body.append(a,b);
    a.focus();
    const {send,close,ack} = setup();
    const result = send(); b.focus(); await result;
    expect([a.value,b.value]).toEqual(["",""]);
    expect(ack).toHaveBeenCalledWith(message.ticket,edit.receipt,false);
    close();
  });
  it("does not deliver to an on-screen keyboard after it closes", async () => {
    vi.spyOn(document,"hasFocus").mockReturnValue(true);
    const apply = vi.fn();
    const {send,close,ack} = setup(apply);
    const result = send(); close(); await result;
    expect(apply).not.toHaveBeenCalled();
    expect(ack).toHaveBeenCalledWith(message.ticket,edit.receipt,false);
  });
});
