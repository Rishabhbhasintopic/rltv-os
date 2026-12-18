// Included by the pinned UxPlay build in place of its device/name register.
// The RTSP worker serializes callbacks. The PIN and pair-verify may arrive
// on different sockets. Only persist the key after proof of possession.
static std::string pending_key;

extern "C" void register_client(void *, const char *, const char *pk, const char *verified) {
    if (!registration_list || !pk || strlen(pk) != 44) return;
    tv_event("accepted", 8);
    if (!verified) {
        pending_key = pk;
        return;
    }
    auto &keys = registered_keys;
    auto it = std::find(keys.begin(), keys.end(), pk);
    if (it == keys.end() && pending_key != pk) return;
    if (it != keys.end()) keys.erase(it);
    keys.push_back(pk);
    if (pending_key == pk) pending_key.clear();
    while (keys.size() > 8) keys.erase(keys.begin());
    const auto tmp = pairing_register + ".tmp";
    std::ofstream out(tmp, std::ios::trunc);
    for (const auto &key : keys) out << key << '\n';
    out.close();
    if (!out || rename(tmp.c_str(), pairing_register.c_str())) {
        remove(tmp.c_str());
        tv_event("unsaved", 7);
    }
}

extern "C" bool check_register(void *, const char *pk) {
    return registration_list && pk && (pending_key == pk ||
        std::find(registered_keys.begin(), registered_keys.end(), pk) != registered_keys.end());
}
