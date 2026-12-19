"""Expose connected ALSA stereo profiles that don't have a live PipeWire sink yet."""
import json
import re
import time


def profiles(cards):
    for card in cards:
        name = card["name"]
        if not name.startswith("alsa_card."):
            continue
        prev = card.get("active_profile", "")
        if isinstance(prev, dict):
            prev = prev.get("name", "")
        if not prev.startswith("output:"):
            continue  # Leave disabled, input-only and Pro Audio cards alone.
        mic = prev.partition("+")[2]
        for port_id, port in card.get("ports", {}).items():
            if port.get("availability") in ("not available", "no", "unavailable"):
                continue
            if not port_id.startswith(("hdmi-output-", "analog-output-")):
                continue
            for profile in port.get("profiles", []):
                output, _, source = profile.partition("+")
                if source != mic or not re.fullmatch(r"output:(analog-stereo|hdmi-stereo(?:-extra\d+)?)", output):
                    continue
                if card["profiles"].get(profile, {}).get("available") in (False, "no"):
                    continue
                device = output.split(":")[1]
                hdmi = device.startswith("hdmi")
                if hdmi and port.get("availability") != "available" and profile != prev:
                    continue
                sink = "alsa_output." + name[len("alsa_card."):] + "." + device
                label = port.get("description") or ("HDMI" if hdmi else "Analog")
                display = port.get("properties", {}).get("device.product.name")
                if display:
                    label += " · " + display
                yield {"id": sink, "name": sink, "description": label,
                       "type": "hdmi" if hdmi else "analog", "active": False}, (name, profile, prev)


def read_profiles(run):
    try:
        return list(profiles(json.loads(run(["pactl", "-f", "json", "list", "cards"]) or "[]")))
    except (ValueError, KeyError, AttributeError, TypeError):
        return []


def choices(live, options):
    by_id = {sink["id"]: dict(sink) for sink in live}
    for item, _ in options:
        if item["id"] in by_id:
            if item["type"] == "hdmi":
                by_id[item["id"]]["description"] = item["description"]
            continue
        by_id[item["id"]] = item
    return sorted(by_id.values(), key=lambda x: (x["type"] != "hdmi", x["id"]))


def switch_profile(target, options, current, execute, live, select):
    """Select only a profile just enumerated by pactl. Restore on disconnect or failure."""
    mapping = next((pair for item, pair in options if item["id"] == target), None)
    failed = {"ok": False, "message": "Output unavailable. Check the cable and refresh."}
    if not mapping:
        return failed
    card, profile, previous = mapping
    if profile == previous or not execute("set-card-profile", card, profile):
        return failed
    done = False
    try:
        for _ in range(20):
            if any(s["id"] == target for s in live()):
                result = select(target)
                done = result.get("ok") and any(s["id"] == target and s["active"] for s in live())
                if done:
                    return result
                break
            time.sleep(.075)
        return failed
    finally:
        if not done:
            execute("set-card-profile", card, previous)
            if current:
                for _ in range(20):
                    if any(s["id"] == current for s in live()):
                        execute("set-default-sink", current)
                        break
                    time.sleep(.075)
