// Maximum Nash Welfare on the command line.
//
// Each item is given to one user. Valuations are additive and non-negative.
// The search maximizes the number of users with positive utility and, subject
// to that, the product of those positive utilities. For a fixed user count that
// ordering matches the geometric mean in the MNW rule, including the case where
// every allocation gives somebody zero.
//
// mnw.py implements the same search order, tie break, pruning bound, and
// fairness check. --benchmark runs the shared instance twice: once without
// pruning and once with it. --batch reads "n m" and n rows of m integers,
// then prints the greedy assignment, the pruned search, and, unless the
// instance is large, the unpruned search. The interactive prompts are unchanged.
// Compile with: g++ -O3 -std=c++17 -o mnw.exe mnw.cpp

#include <algorithm>
#include <chrono>
#include <cstdint>
#include <iostream>
#include <sstream>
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

std::vector<int> greedy_assignment(const std::vector<std::vector<uint64_t>>& valuations) {
    const int user_count = static_cast<int>(valuations.size());
    const int item_count = valuations.empty() ? 0 : static_cast<int>(valuations[0].size());
    std::vector<int> assignment(static_cast<std::size_t>(item_count), 0);
    for (int item = 0; item < item_count; ++item) {
        int best_user = 0;
        uint64_t best_value = valuations[0][static_cast<std::size_t>(item)];
        for (int user = 1; user < user_count; ++user) {
            const uint64_t value = valuations[static_cast<std::size_t>(user)][static_cast<std::size_t>(item)];
            if (value > best_value) {
                best_value = value;
                best_user = user;
            }
        }
        assignment[static_cast<std::size_t>(item)] = best_user;
    }
    return assignment;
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
        const std::vector<int> assignment = greedy_assignment(v_);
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

u128 bundle_value(const std::vector<uint64_t>& row, const std::vector<int>& bundle) {
    u128 sum = 0;
    for (int item : bundle) {
        sum += row[item];
    }
    return sum;
}

bool dominates(const std::vector<u128>& utility, const std::vector<u128>& target) {
    bool weak = true;
    bool strict = false;
    for (std::size_t user = 0; user < utility.size(); ++user) {
        if (utility[user] < target[user]) {
            weak = false;
        } else if (utility[user] > target[user]) {
            strict = true;
        }
    }
    return weak && strict;
}

struct ParetoResult {
    bool checked = false;
    bool optimal = false;
    uint64_t compared = 0;
    std::vector<int> assignment;
    std::vector<u128> utilities;
};

ParetoResult search_pareto(const std::vector<std::vector<uint64_t>>& valuations,
                           const std::vector<int>& assignment) {
    const int user_count = static_cast<int>(valuations.size());
    const int item_count = static_cast<int>(assignment.size());
    std::vector<u128> target(user_count, 0);
    for (int item = 0; item < item_count; ++item) {
        target[assignment[item]] += valuations[assignment[item]][item];
    }

    std::vector<int> current(item_count, 0);
    std::vector<u128> utility(user_count, 0);
    for (int item = 0; item < item_count; ++item) {
        utility[0] += valuations[0][item];
    }

    ParetoResult result;
    result.checked = true;
    uint64_t compared = 0;
    while (true) {
        ++compared;
        if (dominates(utility, target)) {
            result.optimal = false;
            result.compared = compared;
            result.assignment = current;
            result.utilities = utility;
            return result;
        }
        int index = 0;
        while (index < item_count) {
            const int previous = current[index];
            utility[previous] -= valuations[previous][index];
            const int next = previous + 1;
            if (next < user_count) {
                current[index] = next;
                utility[next] += valuations[next][index];
                break;
            }
            current[index] = 0;
            utility[0] += valuations[0][index];
            ++index;
        }
        if (index == item_count) {
            result.optimal = true;
            result.compared = compared;
            return result;
        }
    }
}

void print_bundle_lines(const std::vector<std::string>& users,
                        const std::vector<std::string>& items,
                        const std::vector<int>& assignment,
                        const std::vector<u128>& utilities) {
    std::vector<std::vector<int>> bundles(users.size());
    for (std::size_t item = 0; item < assignment.size(); ++item) {
        bundles[assignment[item]].push_back(static_cast<int>(item));
    }
    for (std::size_t user = 0; user < users.size(); ++user) {
        std::cout << users[user] << ": ";
        if (bundles[user].empty()) {
            std::cout << "none | utility ";
            print_u128(std::cout, utilities[user]);
            std::cout << '\n';
            continue;
        }
        for (std::size_t index = 0; index < bundles[user].size(); ++index) {
            if (index > 0) {
                std::cout << ", ";
            }
            const int item = bundles[user][index];
            std::cout << (item + 1) << ": " << items[item];
        }
        std::cout << " | utility ";
        print_u128(std::cout, utilities[user]);
        std::cout << '\n';
    }
}

void print_fairness(const std::vector<std::string>& users,
                    const std::vector<std::string>& items,
                    const std::vector<std::vector<uint64_t>>& valuations,
                    const std::vector<int>& assignment,
                    bool check_pareto,
                    const std::string& skip_reason) {
    const int user_count = static_cast<int>(users.size());
    std::vector<std::vector<int>> bundles(user_count);
    for (std::size_t item = 0; item < assignment.size(); ++item) {
        bundles[assignment[item]].push_back(static_cast<int>(item));
    }

    struct Envy {
        int user;
        int other;
        u128 own;
        u128 their;
        int item;
        u128 removed;
        u128 rest;
        bool cleared;
    };
    std::vector<Envy> envy;
    for (int user = 0; user < user_count; ++user) {
        const u128 own = bundle_value(valuations[user], bundles[user]);
        for (int other = 0; other < user_count; ++other) {
            if (other == user) {
                continue;
            }
            const u128 their = bundle_value(valuations[user], bundles[other]);
            if (their <= own) {
                continue;
            }
            Envy record{user, other, own, their, -1, 0, their, false};
            if (!bundles[other].empty()) {
                int best = bundles[other][0];
                for (int item : bundles[other]) {
                    if (valuations[user][item] > valuations[user][best] ||
                        (valuations[user][item] == valuations[user][best] && item < best)) {
                        best = item;
                    }
                }
                record.item = best;
                record.removed = valuations[user][best];
                record.rest = their - record.removed;
                record.cleared = record.rest <= own;
            }
            envy.push_back(record);
        }
    }

    std::cout << "\n===== Fairness check =====\n";
    std::cout << "EF: each user values their own bundle at least as highly as every other bundle.\n";
    std::cout << "EF1: for every envious pair, removing the most valued item in the other bundle removes the envy.\n";
    if (envy.empty()) {
        std::cout << "No user envies another user.\n";
    }
    for (const Envy& record : envy) {
        std::cout << users[record.user] << " envies " << users[record.other]
                  << ": own utility ";
        print_u128(std::cout, record.own);
        std::cout << ", value of " << users[record.other] << "'s bundle ";
        print_u128(std::cout, record.their);
        std::cout << ".\n";
        if (record.item < 0) {
            std::cout << "  " << users[record.other]
                      << "'s bundle is empty, so no item can be removed.\n";
            continue;
        }
        std::cout << "  Remove " << (record.item + 1) << ": " << items[record.item]
                  << ", worth ";
        print_u128(std::cout, record.removed);
        std::cout << " to " << users[record.user] << ". Value of the rest is ";
        print_u128(std::cout, record.rest);
        std::cout << ", which is " << (record.cleared ? "within" : "still above")
                  << " " << users[record.user] << "'s utility.\n";
    }
    const bool ef = envy.empty();
    bool ef1 = true;
    for (const Envy& record : envy) {
        if (!record.cleared) {
            ef1 = false;
        }
    }
    std::cout << "Envy-free (EF): " << (ef ? "yes" : "no") << '\n';
    std::cout << "EF1: " << (ef1 ? "yes" : "no") << '\n';
    if (!check_pareto) {
        std::cout << "Pareto optimal: not checked. " << skip_reason << '\n';
        return;
    }
    const ParetoResult pareto = search_pareto(valuations, assignment);
    if (pareto.optimal) {
        std::cout << "Pareto optimal: yes\n";
        std::cout << "Allocations compared: " << pareto.compared << '\n';
        return;
    }
    std::cout << "Pareto optimal: no\n";
    std::cout << "A better assignment exists:\n";
    print_bundle_lines(users, items, pareto.assignment, pareto.utilities);
}

void print_result(const std::vector<std::string>& users,
                  const std::vector<std::string>& items,
                  const std::vector<std::vector<uint64_t>>& valuations,
                  const Outcome& outcome,
                  const std::string& title,
                  bool check_pareto,
                  const std::string& skip_reason) {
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
    print_fairness(users, items, valuations, outcome.assignment, check_pareto, skip_reason);
    std::cout << "For non-negative additive valuations, every MNW allocation is EF1 and Pareto optimal.\n";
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
    print_result(users, items, valuations, full, "Benchmark: full enumeration", true, "");
    const Outcome pruned = timed_search(valuations, true);
    const bool same_allocation = full.assignment == pruned.assignment;
    print_result(users, items, valuations, pruned, "Benchmark: with pruning", !same_allocation,
                 same_allocation
                     ? "The full enumeration already checked Pareto optimality for this allocation."
                     : "");
}

void print_batch_outcome(const char* label, const Outcome& outcome) {
    std::cout << label << "_assignment";
    for (int owner : outcome.assignment) {
        std::cout << ' ' << owner;
    }
    std::cout << '\n' << label << "_utilities";
    for (u128 utility : outcome.utilities) {
        std::cout << ' ';
        print_u128(std::cout, utility);
    }
    std::cout << '\n' << label << "_count " << outcome.positive << '\n';
    std::cout << label << "_product ";
    print_u128(std::cout, outcome.product);
    std::cout << '\n' << label << "_nodes " << outcome.nodes << '\n';
}

void run_batch() {
    std::string line;
    if (!std::getline(std::cin, line)) {
        fail("Unexpected end of input.");
    }
    std::istringstream header(line);
    long long user_count_raw = 0;
    long long item_count_raw = 0;
    if (!(header >> user_count_raw >> item_count_raw)) {
        fail("Batch header must be two positive integers.");
    }
    std::string extra;
    if (header >> extra) {
        fail("Batch header must be two positive integers.");
    }
    // The form stays at 12 items. The 8-by-32 example is larger so the search
    // can run until the page stops it and shows the approximation.
    if (user_count_raw < 1 || item_count_raw < 1 || user_count_raw > 8 || item_count_raw > 32) {
        fail("Batch instance is too large.");
    }
    const int user_count = static_cast<int>(user_count_raw);
    const int item_count = static_cast<int>(item_count_raw);
    std::vector<std::vector<uint64_t>> valuations(
        static_cast<std::size_t>(user_count), std::vector<uint64_t>(static_cast<std::size_t>(item_count)));
    for (int user = 0; user < user_count; ++user) {
        if (!std::getline(std::cin, line)) {
            fail("Unexpected end of input.");
        }
        std::istringstream row(line);
        for (int item = 0; item < item_count; ++item) {
            std::string token;
            if (!(row >> token)) {
                fail("Each row needs one value per item.");
            }
            uint64_t value = 0;
            if (!parse_u64(token, value)) {
                fail("Values must be non-negative integers up to 2^64 - 1.");
            }
            valuations[static_cast<std::size_t>(user)][static_cast<std::size_t>(item)] = value;
        }
        if (row >> extra) {
            fail("A row has too many values.");
        }
    }
    std::cout << "greedy_assignment";
    for (int owner : greedy_assignment(valuations)) {
        std::cout << ' ' << owner;
    }
    std::cout << '\n';
    print_batch_outcome("pruned", timed_search(valuations, true));
    if (allocation_is_large(static_cast<std::size_t>(user_count), static_cast<std::size_t>(item_count))) {
        std::cout << "full_skipped 1\n";
        return;
    }
    print_batch_outcome("full", timed_search(valuations, false));
}

}  // namespace

int main(int argc, char** argv) {
    configure_stdio();
    if (argc == 2 && std::string(argv[1]) == "--benchmark") {
        run_benchmark();
        return 0;
    }
    if (argc == 2 && std::string(argv[1]) == "--batch") {
        run_batch();
        return 0;
    }
    if (argc != 1) {
        fail("Usage: mnw [--benchmark | --batch]");
    }
    const std::vector<std::string> users = read_users();
    const std::vector<std::string> items = read_items();
    print_item_list(items);
    const std::vector<std::vector<uint64_t>> valuations = read_valuations(users, items);
    const bool large = allocation_is_large(users.size(), items.size());
    if (large) {
        std::cout << "This instance is large. The search may take a long time.\n";
        std::cout << "Pareto optimality will not be checked by enumerating allocations.\n";
    }
    const Outcome outcome = timed_search(valuations, true);
    print_result(users, items, valuations, outcome, "MNW allocation", !large,
                 large ? "This instance has more than 5000000 allocations." : "");
    return 0;
}
