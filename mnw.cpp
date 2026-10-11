// Maximum Nash Welfare on the command line.
//
// Each item is given to one user. Valuations are additive and non-negative.
// The search maximizes the number of users with positive utility and, subject
// to that, the product of those positive utilities. For a fixed user count that
// ordering matches the geometric mean in the MNW rule, including the case where
// every allocation gives somebody zero.
//
// mnw.py implements the same search order, tie break, and pruning bound.
// --benchmark runs the shared instance twice: once without pruning and once
// with it. Compile with: g++ -O3 -std=c++17 -o mnw.exe mnw.cpp

#include <algorithm>
#include <chrono>
#include <cstdint>
#include <iostream>
#include <string>
#include <vector>

#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#endif

using u128 = unsigned __int128;

namespace {

constexpr u128 U128_MAX = ~(u128)0;
constexpr uint64_t U64_MAX = ~uint64_t{0};

void fail(const std::string& message) {
    std::cout << message << '\n';
    std::exit(1);
}

void configure_stdio() {
#ifdef _WIN32
    SetConsoleOutputCP(CP_UTF8);
    SetConsoleCP(CP_UTF8);
#endif
}

bool mul_u128(u128 left, u128 right, u128& out) {
    if (left != 0 && right > U128_MAX / left) {
        return false;
    }
    out = left * right;
    return true;
}

void print_u128(std::ostream& out, u128 value) {
    if (value == 0) {
        out << '0';
        return;
    }
    char digits[40];
    int length = 0;
    while (value > 0) {
        digits[length++] = static_cast<char>('0' + static_cast<int>(value % 10));
        value /= 10;
    }
    while (length > 0) {
        out << digits[--length];
    }
}

std::string trim(const std::string& text) {
    const std::size_t first = text.find_first_not_of(" \t\r\n");
    if (first == std::string::npos) {
        return "";
    }
    const std::size_t last = text.find_last_not_of(" \t\r\n");
    return text.substr(first, last - first + 1);
}

std::string read_line(const std::string& prompt) {
    std::cout << prompt << std::flush;
    std::string line;
    if (!std::getline(std::cin, line)) {
        fail("Unexpected end of input.");
    }
    return line;
}

bool parse_u64(const std::string& text, uint64_t& out) {
    if (text.empty()) {
        return false;
    }
    uint64_t value = 0;
    for (char character : text) {
        if (character < '0' || character > '9') {
            return false;
        }
        const uint64_t digit = static_cast<uint64_t>(character - '0');
        if (value > (U64_MAX - digit) / 10) {
            return false;
        }
        value = value * 10 + digit;
    }
    out = value;
    return true;
}

uint64_t read_u64(const std::string& prompt, uint64_t minimum) {
    while (true) {
        const std::string raw = trim(read_line(prompt));
        uint64_t value = 0;
        if (parse_u64(raw, value) && value >= minimum) {
            return value;
        }
        if (minimum == 1) {
            std::cout << "Enter a positive integer.\n";
        } else {
            std::cout << "Enter a non-negative integer up to 2^64 - 1.\n";
        }
    }
}

std::vector<std::string> read_users() {
    const uint64_t count = read_u64("Enter the number of users: ", 1);
    std::vector<std::string> users;
    users.reserve(static_cast<std::size_t>(count));
    for (uint64_t index = 1; index <= count; ++index) {
        while (true) {
            const std::string name = trim(read_line(
                "Enter the name of user " + std::to_string(index) + ": "));
            if (name.empty()) {
                std::cout << "Name cannot be empty.\n";
                continue;
            }
            if (std::find(users.begin(), users.end(), name) != users.end()) {
                std::cout << "This name is already used. Enter a different one.\n";
                continue;
            }
            users.push_back(name);
            break;
        }
    }
    return users;
}

std::vector<std::string> read_items() {
    const uint64_t count = read_u64("Enter the number of items: ", 1);
    std::vector<std::string> items;
    items.reserve(static_cast<std::size_t>(count));
    for (uint64_t item_id = 1; item_id <= count; ++item_id) {
        while (true) {
            const std::string name = trim(read_line(
                "Enter the name of item " + std::to_string(item_id) + ": "));
            if (name.empty()) {
                std::cout << "Name cannot be empty.\n";
                continue;
            }
            items.push_back(name);
            break;
        }
    }
    return items;
}

void print_item_list(const std::vector<std::string>& items) {
    std::cout << "\nItem list:\n";
    for (std::size_t index = 0; index < items.size(); ++index) {
        std::cout << "  " << (index + 1) << ": " << items[index] << '\n';
    }
}

std::vector<std::vector<uint64_t>> read_valuations(
    const std::vector<std::string>& users,
    const std::vector<std::string>& items) {
    std::vector<std::vector<uint64_t>> valuations;
    valuations.reserve(users.size());
    for (const std::string& user : users) {
        std::vector<uint64_t> row;
        row.reserve(items.size());
        for (std::size_t index = 0; index < items.size(); ++index) {
            const std::string prompt = "Enter " + user + "'s value for item " +
                                       std::to_string(index + 1) + " (" +
                                       items[index] + "): ";
            row.push_back(read_u64(prompt, 0));
        }
        valuations.push_back(std::move(row));
    }
    return valuations;
}

std::vector<std::vector<uint64_t>> benchmark_valuations() {
    constexpr int user_count = 4;
    constexpr int item_count = 11;
    std::vector<std::vector<uint64_t>> valuations(
        user_count, std::vector<uint64_t>(item_count));
    for (int user = 0; user < user_count; ++user) {
        for (int item = 0; item < item_count; ++item) {
            valuations[user][item] =
                static_cast<uint64_t>((user * 3 + item * 5 + 7) % 10);
        }
    }
    return valuations;
}

struct NashKey {
    int count;
    u128 product;
};

NashKey nash_key(const std::vector<u128>& utilities) {
    int count = 0;
    u128 product = 1;
    for (u128 utility : utilities) {
        if (utility > 0) {
            ++count;
            if (!mul_u128(product, utility, product)) {
                fail("Nash product exceeds 128 bits. Use smaller valuations.");
            }
        }
    }
    if (count == 0) {
        product = 0;
    }
    return {count, product};
}

class Solver {
public:
    Solver(const std::vector<std::vector<uint64_t>>& valuations, bool prune)
        : v_(valuations),
          n_(static_cast<int>(valuations.size())),
          m_(valuations.empty() ? 0 : static_cast<int>(valuations[0].size())),
          prune_(prune),
          u_(static_cast<std::size_t>(n_), 0),
          assignment_(static_cast<std::size_t>(m_), 0),
          best_assignment_(static_cast<std::size_t>(m_), 0) {
        if (n_ <= 0 || m_ <= 0) {
            fail("Need at least one user and one item.");
        }
        for (const auto& row : v_) {
            if (static_cast<int>(row.size()) != m_) {
                fail("Every user must value every item.");
            }
        }
        build_suffix();
        install_greedy();
    }

    void search(int item) {
        ++nodes_;
        if (item == m_) {
            adopt_if_better(assignment_, u_);
            return;
        }
        if (prune_ && should_prune(item)) {
            return;
        }
        for (int user = 0; user < n_; ++user) {
            assignment_[item] = user;
            u_[user] += v_[user][item];
            search(item + 1);
            u_[user] -= v_[user][item];
        }
    }

    const std::vector<int>& assignment() const { return best_assignment_; }

    std::vector<u128> utilities() const {
        std::vector<u128> totals(static_cast<std::size_t>(n_), 0);
        for (int item = 0; item < m_; ++item) {
            const int user = best_assignment_[item];
            totals[user] += v_[user][item];
        }
        return totals;
    }

    int positive() const { return best_count_; }
    u128 product() const { return best_product_; }
    uint64_t nodes() const { return nodes_; }

    void check_outcome(const std::vector<u128>& utilities) const {
        const NashKey key = nash_key(utilities);
        if (key.count != best_count_ || key.product != best_product_) {
            fail("Internal error: stored Nash key does not match the allocation.");
        }
    }

private:
    const std::vector<std::vector<uint64_t>>& v_;
    int n_;
    int m_;
    bool prune_;
    std::vector<std::vector<u128>> suffix_;
    std::vector<u128> u_;
    std::vector<int> assignment_;
    std::vector<int> best_assignment_;
    int best_count_ = -1;
    u128 best_product_ = 0;
    uint64_t nodes_ = 0;

    void build_suffix() {
        suffix_.assign(static_cast<std::size_t>(n_),
                       std::vector<u128>(static_cast<std::size_t>(m_ + 1), 0));
        for (int user = 0; user < n_; ++user) {
            for (int item = m_ - 1; item >= 0; --item) {
                const u128 next = suffix_[user][item + 1] + v_[user][item];
                if (next < suffix_[user][item + 1]) {
                    fail("A user's total value exceeds 128 bits. Use smaller valuations.");
                }
                suffix_[user][item] = next;
            }
        }
    }

    std::vector<u128> utilities_of(const std::vector<int>& assignment) const {
        std::vector<u128> totals(static_cast<std::size_t>(n_), 0);
        for (int item = 0; item < m_; ++item) {
            const int user = assignment[item];
            totals[user] += v_[user][item];
        }
        return totals;
    }

    void adopt_if_better(const std::vector<int>& assignment,
                         const std::vector<u128>& utilities) {
        const NashKey key = nash_key(utilities);
        if (key.count > best_count_ ||
            (key.count == best_count_ && key.product > best_product_)) {
            best_count_ = key.count;
            best_product_ = key.product;
            best_assignment_ = assignment;
        }
    }

    void install_greedy() {
        std::vector<int> assignment(static_cast<std::size_t>(m_), 0);
        for (int item = 0; item < m_; ++item) {
            int best_user = 0;
            uint64_t best_value = v_[0][item];
            for (int user = 1; user < n_; ++user) {
                if (v_[user][item] > best_value) {
                    best_value = v_[user][item];
                    best_user = user;
                }
            }
            assignment[item] = best_user;
        }
        adopt_if_better(assignment, utilities_of(assignment));
    }

    bool should_prune(int item) const {
        int opt_count = 0;
        u128 opt_product = 1;
        for (int user = 0; user < n_; ++user) {
            const u128 base = u_[user];
            const u128 extra = suffix_[user][item];
            if (base > U128_MAX - extra) {
                return false;
            }
            const u128 optimistic = base + extra;
            if (optimistic == 0) {
                continue;
            }
            ++opt_count;
            if (!mul_u128(opt_product, optimistic, opt_product)) {
                return false;
            }
        }
        if (opt_count == 0) {
            opt_product = 0;
        }
        if (opt_count < best_count_) {
            return true;
        }
        if (opt_count == best_count_ && opt_product <= best_product_) {
            return true;
        }
        return false;
    }
};

bool allocation_is_large(std::size_t user_count, std::size_t item_count) {
    uint64_t leaves = 1;
    constexpr uint64_t limit = 5000000;
    for (std::size_t item = 0; item < item_count; ++item) {
        if (user_count == 0 || leaves > limit / user_count) {
            return true;
        }
        leaves *= static_cast<uint64_t>(user_count);
    }
    return false;
}

struct Outcome {
    std::vector<int> assignment;
    std::vector<u128> utilities;
    int positive;
    u128 product;
    uint64_t nodes;
    double elapsed_ms;
};

Outcome timed_search(const std::vector<std::vector<uint64_t>>& valuations, bool prune) {
    Solver solver(valuations, prune);
    const auto start = std::chrono::steady_clock::now();
    solver.search(0);
    const auto stop = std::chrono::steady_clock::now();
    const std::vector<u128> utilities = solver.utilities();
    solver.check_outcome(utilities);
    return {solver.assignment(), utilities, solver.positive(), solver.product(),
            solver.nodes(),
            std::chrono::duration<double, std::milli>(stop - start).count()};
}

void print_result(const std::vector<std::string>& users,
                  const std::vector<std::string>& items,
                  const Outcome& outcome,
                  const std::string& title) {
    std::cout << "\n===== " << title << " =====\n";
    std::vector<std::vector<int>> bundles(users.size());
    for (std::size_t item = 0; item < outcome.assignment.size(); ++item) {
        bundles[outcome.assignment[item]].push_back(static_cast<int>(item));
    }
    for (std::size_t user = 0; user < users.size(); ++user) {
        const auto& received_items = bundles[user];
        if (received_items.empty()) {
            std::cout << users[user] << ": none | utility 0\n";
            continue;
        }
        std::cout << users[user] << ": ";
        for (std::size_t index = 0; index < received_items.size(); ++index) {
            if (index > 0) {
                std::cout << ", ";
            }
            const int item = received_items[index];
            std::cout << (item + 1) << ": " << items[item];
        }
        std::cout << " | utility ";
        print_u128(std::cout, outcome.utilities[user]);
        std::cout << '\n';
    }
    std::cout << "Positive agents: " << outcome.positive << '\n';
    std::cout << "Nash product: ";
    print_u128(std::cout, outcome.product);
    std::cout << "\nNodes visited: " << outcome.nodes << '\n';
    std::cout.setf(std::ios::fixed);
    std::cout.precision(3);
    std::cout << "Time: " << outcome.elapsed_ms << " ms\n";
    std::cout << "For non-negative additive valuations, this allocation is EF1 and Pareto optimal.\n";
}

void print_benchmark_instance(const std::vector<std::string>& users,
                              const std::vector<std::vector<uint64_t>>& valuations) {
    std::cout << "Instance: 4 users, 11 items\n";
    std::cout << "Formula: v[i][j] = (3 * i + 5 * j + 7) mod 10\n";
    for (std::size_t user = 0; user < users.size(); ++user) {
        std::cout << users[user] << ':';
        for (uint64_t value : valuations[user]) {
            std::cout << ' ' << value;
        }
        std::cout << '\n';
    }
}

void run_benchmark() {
    const std::vector<std::string> users = {"User1", "User2", "User3", "User4"};
    std::vector<std::string> items;
    items.reserve(11);
    for (int index = 1; index <= 11; ++index) {
        items.push_back("Item" + std::to_string(index));
    }
    const std::vector<std::vector<uint64_t>> valuations = benchmark_valuations();
    print_benchmark_instance(users, valuations);
    const Outcome full = timed_search(valuations, false);
    print_result(users, items, full, "Benchmark: full enumeration");
    const Outcome pruned = timed_search(valuations, true);
    print_result(users, items, pruned, "Benchmark: with pruning");
}

}  // namespace

int main(int argc, char** argv) {
    configure_stdio();
    if (argc == 2 && std::string(argv[1]) == "--benchmark") {
        run_benchmark();
        return 0;
    }
    if (argc != 1) {
        fail("Usage: mnw [--benchmark]");
    }
    const std::vector<std::string> users = read_users();
    const std::vector<std::string> items = read_items();
    print_item_list(items);
    const std::vector<std::vector<uint64_t>> valuations = read_valuations(users, items);
    if (allocation_is_large(users.size(), items.size())) {
        std::cout << "This instance is large. The search may take a long time.\n";
    }
    const Outcome outcome = timed_search(valuations, true);
    print_result(users, items, outcome, "MNW allocation");
    return 0;
}
