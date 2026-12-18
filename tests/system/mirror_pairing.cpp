// Exercise the same callbacks as the receiver with synthetic keys.
#include <algorithm>
#include <cassert>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <string>
#include <vector>
#include <unistd.h>

static bool registration_list = true;
static std::vector<std::string> registered_keys;
static std::string pairing_register;
static void tv_event(const char *event, size_t length) {
    assert(std::string(event, length) == "accepted");
}

#include "../../scripts/mirror-pairing.h"

static std::string key(char c) {
    return std::string(43, c) + "=";
}

static void enroll(char c) {
    auto pk = key(c);
    assert(!check_register(nullptr, pk.c_str()));
    register_client(nullptr, nullptr, pk.c_str(), nullptr);
    assert(check_register(nullptr, pk.c_str()));
    assert(std::find(registered_keys.begin(), registered_keys.end(), pk) == registered_keys.end());
    register_client(nullptr, nullptr, pk.c_str(), "verified");
    assert(registered_keys.back() == pk);
}

int main() {
    char dir[] = "/tmp/rltv-registration-XXXXXX";
    assert(mkdtemp(dir));
    pairing_register = std::string(dir) + "/devices";
    // An unconfirmed key stays in this process only.
    register_client(nullptr, nullptr, key('Z').c_str(), nullptr);
    assert(access(pairing_register.c_str(), F_OK) != 0);
    for (char c : std::string("ABCDEFGH")) enroll(c);
    assert(!check_register(nullptr, key('Z').c_str()));
    register_client(nullptr, nullptr, key('A').c_str(), "verified");
    enroll('I');
    assert(!check_register(nullptr, key('B').c_str()));
    assert(check_register(nullptr, key('A').c_str()));
    assert(registered_keys.size() == 8);
    std::ifstream saved(pairing_register);
    std::string line;
    for (char c : std::string("CDEFGHAI")) {
        assert(std::getline(saved, line) && line == key(c));
    }
    assert(!std::getline(saved, line));
    assert(!remove(pairing_register.c_str()));
    assert(!rmdir(dir));
    puts("Verified key enrollment, deduplication and eviction");
}
