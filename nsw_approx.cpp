// 2-approximate Maximum Nash Welfare on the command line.
//
// The same algorithm as nsw_approx.py (Garg and McGlaughlin, IJCAI 2019), with
// the same steps, visiting orders, and tie breaks. Three things differ:
//
// - Money is counted in integer units of Delta, so the max-flow, the cycle
//   cancelling, and every spending comparison are exact. Prices are long
//   double. Delta is a power of two, so price / Delta is computed exactly and a
//   price is a multiple of Delta exactly when that quotient is an integer. A
//   price that reaches the next multiple of Delta is set to that multiple, as
//   it would be with fractions. Bang-per-buck ties allow a relative error of
//   TIE.
// - Delta stops halving at 2^-MAX_DELTA_BITS, where the units still fit in 64
//   bits and in the long double mantissa. nsw_approx.py keeps halving with
//   fractions, which only happens when its stopping rule never settles.
// - One price ascent gives up after max(20000, 4nm) events instead of 20000.
//   The first ascent alone needs more than 20000 at 64 users and 256 items.
//
// --batch reads "n m" and n rows of m integers, then prints the assignment,
// the utilities, whether the market cleared, whether the result is Prop-1, the
// final Delta exponent, the number of halvings, and the time in milliseconds.
// Compile with: g++ -O3 -std=c++17 -o nsw_approx.exe nsw_approx.cpp

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <deque>
#include <iostream>
#include <sstream>
#include <string>
#include <vector>

namespace {

using u128 = unsigned __int128;
using Real = long double;
using Values = std::vector<std::vector<uint64_t>>;
using Units = std::vector<std::vector<int64_t>>;

constexpr int MAX_DELTA_BITS = 40;
constexpr Real TIE = 1e-12L;
// Much tighter than TIE: setting a price to a multiple of Delta moves it off
// price * alpha, and doing that for near misses splits prices that should
// stay tied until they drift apart by more than TIE.
constexpr Real SNAP = 1e-15L;
constexpr uint64_t U64_MAX = ~uint64_t{0};

void fail(const std::string& message) {
    std::cout << message << '\n';
    std::exit(1);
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

bool same_bang(Real left, Real right) {
    return std::fabs(left - right) <= TIE * std::max(left, right);
}

int64_t whole_units(int bits) {
    return int64_t{1} << bits;
}

// Smallest multiple of Delta above the price, capped at 1, in units of Delta.
int64_t capacity_units(Real price, int bits) {
    if (price >= 1) {
        return whole_units(bits);
    }
    const int64_t next = static_cast<int64_t>(std::floor(std::ldexp(price, bits))) + 1;
    return std::min(whole_units(bits), next);
}

Real next_multiple(Real price, int bits) {
    const Real next = std::ldexp(std::floor(std::ldexp(price, bits)) + 1, -bits);
    return next > 1 ? Real{1} : next;
}

// The factor that lifts the price to the next multiple of Delta, or 0 if the
// item's capacity cannot grow.
Real capacity_alpha(Real price, int bits) {
    if (price <= 0 || price >= 1 || capacity_units(price, bits) >= whole_units(bits)) {
        return 0;
    }
    const Real next = next_multiple(price, bits);
    if (next <= price || capacity_units(next, bits) <= capacity_units(price, bits)) {
        return 0;
    }
    return next / price;
}

std::vector<std::vector<int>> mbb_items(const Values& values, const std::vector<Real>& prices) {
    std::vector<std::vector<int>> lists(values.size());
    for (std::size_t user = 0; user < values.size(); ++user) {
        Real best = -1;
        for (std::size_t item = 0; item < prices.size(); ++item) {
            if (values[user][item] == 0 || prices[item] <= 0) {
                continue;
            }
            best = std::max(best, static_cast<Real>(values[user][item]) / prices[item]);
        }
        if (best < 0) {
            continue;
        }
        for (std::size_t item = 0; item < prices.size(); ++item) {
            if (values[user][item] == 0 || prices[item] <= 0) {
                continue;
            }
            if (same_bang(static_cast<Real>(values[user][item]) / prices[item], best)) {
                lists[user].push_back(static_cast<int>(item));
            }
        }
    }
    return lists;
}

// Edmonds-Karp. Each node visits its neighbours in the order the edges were
// first touched, which is the order nsw_approx.py's dictionaries keep.
struct FlowGraph {
    int size;
    std::vector<std::vector<int>> order;
    std::vector<int64_t> residual;
    std::vector<int64_t> initial;
    std::vector<char> present;

    explicit FlowGraph(int node_count)
        : size(node_count),
          order(static_cast<std::size_t>(node_count)),
          residual(static_cast<std::size_t>(node_count) * node_count, 0),
          initial(static_cast<std::size_t>(node_count) * node_count, 0),
          present(static_cast<std::size_t>(node_count) * node_count, 0) {}

    std::size_t at(int start, int end) const {
        return static_cast<std::size_t>(start) * size + end;
    }

    void touch(int start, int end) {
        if (!present[at(start, end)]) {
            present[at(start, end)] = 1;
            order[static_cast<std::size_t>(start)].push_back(end);
        }
    }

    void add(int start, int end, int64_t capacity) {
        if (capacity <= 0) {
            return;
        }
        touch(start, end);
        residual[at(start, end)] += capacity;
        initial[at(start, end)] += capacity;
    }

    void run(int source, int sink) {
        std::vector<int> parent(static_cast<std::size_t>(size));
        while (true) {
            std::fill(parent.begin(), parent.end(), -1);
            parent[static_cast<std::size_t>(source)] = source;
            std::deque<int> queue = {source};
            while (!queue.empty() && parent[static_cast<std::size_t>(sink)] == -1) {
                const int node = queue.front();
                queue.pop_front();
                for (int next : order[static_cast<std::size_t>(node)]) {
                    if (residual[at(node, next)] > 0 && parent[static_cast<std::size_t>(next)] == -1) {
                        parent[static_cast<std::size_t>(next)] = node;
                        queue.push_back(next);
                    }
                }
            }
            if (parent[static_cast<std::size_t>(sink)] == -1) {
                return;
            }
            int64_t bottleneck = -1;
            for (int node = sink; node != source; node = parent[static_cast<std::size_t>(node)]) {
                const int64_t capacity = residual[at(parent[static_cast<std::size_t>(node)], node)];
                bottleneck = bottleneck < 0 ? capacity : std::min(bottleneck, capacity);
            }
            for (int node = sink; node != source; node = parent[static_cast<std::size_t>(node)]) {
                const int previous = parent[static_cast<std::size_t>(node)];
                residual[at(previous, node)] -= bottleneck;
                touch(node, previous);
                residual[at(node, previous)] += bottleneck;
            }
        }
    }

    int64_t flow(int start, int end) const {
        return initial[at(start, end)] - residual[at(start, end)];
    }
};

Units delta_allocation(const Values& values,
                       const std::vector<Real>& prices,
                       int bits,
                       const std::vector<int64_t>& budgets) {
    const int user_count = static_cast<int>(values.size());
    const int item_count = static_cast<int>(prices.size());
    const auto mbb = mbb_items(values, prices);
    const int source = 0;
    const int sink = user_count + item_count + 1;
    FlowGraph graph(sink + 1);
    for (int user = 0; user < user_count; ++user) {
        graph.add(source, 1 + user, budgets[static_cast<std::size_t>(user)]);
        for (int item : mbb[static_cast<std::size_t>(user)]) {
            graph.add(1 + user, 1 + user_count + item, whole_units(bits));
        }
    }
    for (int item = 0; item < item_count; ++item) {
        graph.add(1 + user_count + item, sink, capacity_units(prices[static_cast<std::size_t>(item)], bits));
    }
    graph.run(source, sink);
    Units spending(values.size(), std::vector<int64_t>(prices.size(), 0));
    for (int user = 0; user < user_count; ++user) {
        for (int item = 0; item < item_count; ++item) {
            spending[static_cast<std::size_t>(user)][static_cast<std::size_t>(item)] =
                graph.flow(1 + user, 1 + user_count + item);
        }
    }
    return spending;
}

int surplus_user(const Units& spending, const std::vector<int64_t>& budgets) {
    for (std::size_t user = 0; user < spending.size(); ++user) {
        int64_t spent = 0;
        for (int64_t amount : spending[user]) {
            spent += amount;
        }
        if (spent < budgets[user]) {
            return static_cast<int>(user);
        }
    }
    return -1;
}

std::vector<int> reachable_items(int origin,
                                 const Values& values,
                                 const std::vector<Real>& prices,
                                 const Units& spending) {
    const auto mbb = mbb_items(values, prices);
    const std::size_t user_count = values.size();
    const std::size_t item_count = prices.size();
    std::vector<char> seen_user(user_count, 0);
    std::vector<char> seen_item(item_count, 0);
    std::vector<int> stack = {origin};
    seen_user[static_cast<std::size_t>(origin)] = 1;
    while (!stack.empty()) {
        const int user = stack.back();
        stack.pop_back();
        std::vector<char> wanted(item_count, 0);
        for (int item : mbb[static_cast<std::size_t>(user)]) {
            wanted[static_cast<std::size_t>(item)] = 1;
        }
        for (std::size_t item = 0; item < item_count; ++item) {
            if (spending[static_cast<std::size_t>(user)][item] > 0) {
                wanted[item] = 1;
            }
        }
        for (std::size_t item = 0; item < item_count; ++item) {
            if (!wanted[item] || seen_item[item]) {
                continue;
            }
            seen_item[item] = 1;
            for (std::size_t other = 0; other < user_count; ++other) {
                if (spending[other][item] > 0 && !seen_user[other]) {
                    seen_user[other] = 1;
                    stack.push_back(static_cast<int>(other));
                }
            }
        }
    }
    std::vector<int> region;
    for (std::size_t item = 0; item < item_count; ++item) {
        if (seen_item[item]) {
            region.push_back(static_cast<int>(item));
        }
    }
    return region;
}

// Returns 0 when no price increase changes anything.
Real next_alpha(const Values& values, const std::vector<Real>& prices, const std::vector<int>& region, int bits) {
    Real alpha = 0;
    auto consider = [&alpha](Real candidate) {
        if (candidate <= 1) {
            return;
        }
        if (alpha == 0 || candidate < alpha) {
            alpha = candidate;
        }
    };
    std::vector<char> in_region(prices.size(), 0);
    for (int item : region) {
        in_region[static_cast<std::size_t>(item)] = 1;
        consider(capacity_alpha(prices[static_cast<std::size_t>(item)], bits));
    }
    for (const auto& row : values) {
        Real best = -1;
        Real outside = -1;
        for (std::size_t item = 0; item < prices.size(); ++item) {
            if (row[item] == 0 || prices[item] <= 0) {
                continue;
            }
            const Real bang = static_cast<Real>(row[item]) / prices[item];
            best = std::max(best, bang);
            if (!in_region[item] && bang > outside) {
                outside = bang;
            }
        }
        if (best < 0) {
            continue;
        }
        bool all_inside = true;
        for (std::size_t item = 0; item < prices.size(); ++item) {
            if (row[item] == 0 || prices[item] <= 0) {
                continue;
            }
            if (!in_region[item] && same_bang(static_cast<Real>(row[item]) / prices[item], best)) {
                all_inside = false;
                break;
            }
        }
        if (!all_inside || outside <= 0 || outside >= best) {
            continue;
        }
        consider(best / outside);
    }
    return alpha;
}

bool price_increase(const Values& values, std::vector<Real>& prices, int bits, Units& spending) {
    std::vector<int64_t> budgets(values.size(), 0);
    for (std::size_t user = 0; user < values.size(); ++user) {
        for (uint64_t value : values[user]) {
            if (value > 0) {
                budgets[user] = whole_units(bits);
                break;
            }
        }
    }
    const long long event_limit =
        std::max<long long>(20000, 4LL * static_cast<long long>(values.size() * values[0].size()));
    for (long long event = 0; event < event_limit; ++event) {
        spending = delta_allocation(values, prices, bits, budgets);
        const int origin = surplus_user(spending, budgets);
        if (origin < 0) {
            return true;
        }
        const auto region = reachable_items(origin, values, prices, spending);
        if (region.empty()) {
            return false;
        }
        const Real alpha = next_alpha(values, prices, region, bits);
        if (alpha == 0) {
            return false;
        }
        for (int item : region) {
            Real& price = prices[static_cast<std::size_t>(item)];
            const Real step = capacity_alpha(price, bits);
            const Real target = step > 0 && std::fabs(step - alpha) <= SNAP * alpha ? next_multiple(price, bits) : Real{0};
            price *= alpha;
            if (target > 0) {
                price = target;
            }
        }
    }
    fail("Price ascent did not finish.");
    return false;
}

std::vector<Real> initial_prices(const Values& values) {
    const std::size_t item_count = values[0].size();
    std::vector<Real> prices(item_count, 0);
    for (std::size_t item = 0; item < item_count; ++item) {
        Real best = 0;
        for (const auto& row : values) {
            u128 total = 0;
            for (uint64_t value : row) {
                total += value;
            }
            if (total == 0 || row[item] == 0) {
                continue;
            }
            best = std::max(best, static_cast<Real>(row[item]) / static_cast<Real>(total));
        }
        prices[item] = best / 2;
    }
    return prices;
}

int initial_bits(std::size_t item_count) {
    int bits = 0;
    while ((std::size_t{1} << bits) < 2 * std::max<std::size_t>(item_count, 1)) {
        ++bits;
    }
    return bits;
}

int bit_length(uint64_t value) {
    int length = 0;
    while (value > 0) {
        ++length;
        value >>= 1;
    }
    return length;
}

long long halving_budget(const Values& values) {
    int bits = 1;
    for (const auto& row : values) {
        uint64_t low = 0;
        uint64_t high = 0;
        int positive = 0;
        for (uint64_t value : row) {
            if (value == 0) {
                continue;
            }
            low = positive == 0 ? value : std::min(low, value);
            high = std::max(high, value);
            ++positive;
        }
        if (positive < 2) {
            continue;
        }
        bits = std::max(bits, bit_length(std::max<uint64_t>(high / low, 1)));
    }
    const long long items = static_cast<long long>(values[0].size());
    return 8 * items * bits + 4 * items;
}

Real money_gap(const std::vector<Real>& prices, const Units& spending, int bits) {
    Real gap = 0;
    for (std::size_t item = 0; item < prices.size(); ++item) {
        int64_t spent = 0;
        for (const auto& row : spending) {
            spent += row[item];
        }
        gap = std::max(gap, std::fabs(std::ldexp(static_cast<Real>(spent), -bits) - std::min(Real{1}, prices[item])));
    }
    return gap;
}

bool near_rounding_cut(const std::vector<Real>& prices, int bits) {
    const Real tolerance = std::ldexp(Real{4}, -bits);
    for (Real price : prices) {
        if (std::fabs(price - Real{0.5}) <= tolerance || std::fabs(price - 1) <= tolerance) {
            return true;
        }
    }
    return false;
}

struct Equilibrium {
    std::vector<Real> prices;
    Units spending;
    bool cleared = false;
    int bits = 0;
    int halvings = 0;
};

Equilibrium spending_restricted_equilibrium(const Values& values) {
    Equilibrium market;
    market.prices = initial_prices(values);
    market.bits = initial_bits(values[0].size());
    const long long rounds = halving_budget(values);
    const int item_count = static_cast<int>(values[0].size());
    std::vector<char> previous;
    bool has_previous = false;
    int stable = 0;
    for (long long round = 0; round <= rounds; ++round) {
        ++market.halvings;
        market.cleared = price_increase(values, market.prices, market.bits, market.spending);
        if (!market.cleared) {
            break;
        }
        std::vector<char> support;
        support.reserve(values.size() * values[0].size());
        for (const auto& row : market.spending) {
            for (int64_t amount : row) {
                support.push_back(amount > 0 ? 1 : 0);
            }
        }
        const Real gap = money_gap(market.prices, market.spending, market.bits);
        const bool near_cut = near_rounding_cut(market.prices, market.bits);
        if (has_previous && support == previous && gap <= std::ldexp(Real{1}, -market.bits) && !near_cut) {
            ++stable;
        } else {
            stable = 0;
        }
        previous = support;
        has_previous = true;
        if (stable >= item_count && market.bits >= 24) {
            break;
        }
        if (market.bits >= MAX_DELTA_BITS) {
            break;
        }
        ++market.bits;
    }
    return market;
}

// Same node order as nsw_approx.py's dictionary: users are 0..n-1 and items
// are n..n+m-1, listed in the order they first appear.
struct CycleSearch {
    const Units& spending;
    int user_count;
    std::vector<std::vector<int>> adjacent;
    std::vector<int> nodes;
    std::vector<int> color;
    std::vector<int> parent;

    explicit CycleSearch(const Units& spend)
        : spending(spend), user_count(static_cast<int>(spend.size())) {
        const int item_count = static_cast<int>(spend[0].size());
        adjacent.assign(static_cast<std::size_t>(user_count + item_count), {});
        std::vector<char> listed(static_cast<std::size_t>(user_count + item_count), 0);
        auto list = [&](int node) {
            if (!listed[static_cast<std::size_t>(node)]) {
                listed[static_cast<std::size_t>(node)] = 1;
                nodes.push_back(node);
            }
        };
        for (int user = 0; user < user_count; ++user) {
            for (int item = 0; item < item_count; ++item) {
                if (spend[static_cast<std::size_t>(user)][static_cast<std::size_t>(item)] <= 0) {
                    continue;
                }
                const int good = user_count + item;
                list(user);
                adjacent[static_cast<std::size_t>(user)].push_back(good);
                list(good);
                adjacent[static_cast<std::size_t>(good)].push_back(user);
            }
        }
        color.assign(adjacent.size(), 0);
        parent.assign(adjacent.size(), -1);
    }

    std::vector<int> walk(int node, int previous) {
        color[static_cast<std::size_t>(node)] = 1;
        parent[static_cast<std::size_t>(node)] = previous;
        for (int next : adjacent[static_cast<std::size_t>(node)]) {
            if (next == previous) {
                continue;
            }
            if (color[static_cast<std::size_t>(next)] == 1) {
                std::vector<int> chain = {node};
                int cursor = node;
                while (cursor != next) {
                    cursor = parent[static_cast<std::size_t>(cursor)];
                    chain.push_back(cursor);
                }
                std::reverse(chain.begin(), chain.end());
                return chain;
            }
            if (color[static_cast<std::size_t>(next)] == 0) {
                auto found = walk(next, node);
                if (!found.empty()) {
                    return found;
                }
            }
        }
        color[static_cast<std::size_t>(node)] = 2;
        return {};
    }

    // Edges of one cycle as (user, item) pairs, or empty if the support is a forest.
    std::vector<std::pair<int, int>> find() {
        for (int node : nodes) {
            if (color[static_cast<std::size_t>(node)] != 0) {
                continue;
            }
            const auto found = walk(node, -1);
            if (found.empty()) {
                continue;
            }
            std::vector<std::pair<int, int>> edges;
            for (std::size_t index = 0; index < found.size(); ++index) {
                const int left = found[index];
                const int right = found[(index + 1) % found.size()];
                if (left < user_count) {
                    edges.emplace_back(left, right - user_count);
                } else {
                    edges.emplace_back(right, left - user_count);
                }
            }
            return edges;
        }
        return {};
    }
};

void cancel_cycles(Units& spending) {
    while (true) {
        CycleSearch search(spending);
        const auto cycle = search.find();
        if (cycle.empty()) {
            return;
        }
        int64_t epsilon = -1;
        for (std::size_t index = 1; index < cycle.size(); index += 2) {
            const int64_t amount = spending[static_cast<std::size_t>(cycle[index].first)]
                                           [static_cast<std::size_t>(cycle[index].second)];
            epsilon = epsilon < 0 ? amount : std::min(epsilon, amount);
        }
        for (std::size_t index = 0; index < cycle.size(); ++index) {
            int64_t& amount = spending[static_cast<std::size_t>(cycle[index].first)]
                                      [static_cast<std::size_t>(cycle[index].second)];
            amount += index % 2 ? -epsilon : epsilon;
        }
    }
}

std::vector<std::vector<Real>> scale_to_prices(const Values& values, const std::vector<Real>& prices) {
    std::vector<std::vector<Real>> scaled;
    for (const auto& row : values) {
        Real alpha = -1;
        for (std::size_t item = 0; item < prices.size(); ++item) {
            if (row[item] > 0 && prices[item] > 0) {
                alpha = std::max(alpha, static_cast<Real>(row[item]) / prices[item]);
            }
        }
        if (alpha < 0) {
            alpha = 1;
        }
        std::vector<Real> line;
        for (uint64_t value : row) {
            line.push_back(static_cast<Real>(value) / alpha);
        }
        scaled.push_back(line);
    }
    return scaled;
}

using Links = std::vector<std::vector<std::pair<int, int>>>;

void match_tree(const std::vector<int>& component,
                const Links& links,
                const std::vector<std::vector<Real>>& scaled,
                std::vector<int>& assignment) {
    std::vector<Real> current(links.size(), 0);
    for (std::size_t item = 0; item < assignment.size(); ++item) {
        const int owner = assignment[item];
        if (owner >= 0) {
            current[static_cast<std::size_t>(owner)] += scaled[static_cast<std::size_t>(owner)][item];
        }
    }
    std::vector<int> order = component;
    std::stable_sort(order.begin(), order.end(), [&current](int left, int right) {
        if (current[static_cast<std::size_t>(left)] != current[static_cast<std::size_t>(right)]) {
            return current[static_cast<std::size_t>(left)] > current[static_cast<std::size_t>(right)];
        }
        return left < right;
    });
    int chosen = -1;
    for (int user : order) {
        Real extra = 0;
        for (const auto& link : links[static_cast<std::size_t>(user)]) {
            extra = std::max(extra, scaled[static_cast<std::size_t>(user)][static_cast<std::size_t>(link.second)]);
        }
        if (current[static_cast<std::size_t>(user)] + extra >= 1 - TIE) {
            chosen = user;
            break;
        }
    }
    if (chosen < 0) {
        chosen = order[0];
    }
    std::vector<char> seen(links.size(), 0);
    seen[static_cast<std::size_t>(chosen)] = 1;
    std::deque<int> queue = {chosen};
    while (!queue.empty()) {
        const int user = queue.front();
        queue.pop_front();
        for (const auto& [other, item] : links[static_cast<std::size_t>(user)]) {
            if (seen[static_cast<std::size_t>(other)]) {
                continue;
            }
            seen[static_cast<std::size_t>(other)] = 1;
            assignment[static_cast<std::size_t>(item)] = other;
            queue.push_back(other);
        }
    }
}

std::vector<int> round_equilibrium(const Values& values, const std::vector<Real>& prices, Units spend) {
    const int user_count = static_cast<int>(values.size());
    const int item_count = static_cast<int>(prices.size());
    cancel_cycles(spend);
    const auto scaled = scale_to_prices(values, prices);

    std::vector<int> parent_agent(static_cast<std::size_t>(item_count), -1);
    std::vector<std::vector<int>> child_agents(static_cast<std::size_t>(item_count));
    {
        std::vector<char> seen_user(static_cast<std::size_t>(user_count), 0);
        std::vector<char> seen_item(static_cast<std::size_t>(item_count), 0);
        for (int root = 0; root < user_count; ++root) {
            bool has_goods = false;
            for (int item = 0; item < item_count; ++item) {
                has_goods = has_goods || spend[static_cast<std::size_t>(root)][static_cast<std::size_t>(item)] > 0;
            }
            if (seen_user[static_cast<std::size_t>(root)] || !has_goods) {
                continue;
            }
            std::deque<int> queue = {root};
            seen_user[static_cast<std::size_t>(root)] = 1;
            while (!queue.empty()) {
                const int user = queue.front();
                queue.pop_front();
                for (int item = 0; item < item_count; ++item) {
                    if (spend[static_cast<std::size_t>(user)][static_cast<std::size_t>(item)] <= 0 ||
                        seen_item[static_cast<std::size_t>(item)]) {
                        continue;
                    }
                    seen_item[static_cast<std::size_t>(item)] = 1;
                    parent_agent[static_cast<std::size_t>(item)] = user;
                    for (int other = 0; other < user_count; ++other) {
                        if (spend[static_cast<std::size_t>(other)][static_cast<std::size_t>(item)] <= 0 ||
                            seen_user[static_cast<std::size_t>(other)]) {
                            continue;
                        }
                        seen_user[static_cast<std::size_t>(other)] = 1;
                        child_agents[static_cast<std::size_t>(item)].push_back(other);
                        queue.push_back(other);
                    }
                }
            }
        }
    }

    std::vector<int> assignment(static_cast<std::size_t>(item_count), -1);
    for (int item = 0; item < item_count; ++item) {
        if (parent_agent[static_cast<std::size_t>(item)] < 0 || !child_agents[static_cast<std::size_t>(item)].empty()) {
            continue;
        }
        assignment[static_cast<std::size_t>(item)] = parent_agent[static_cast<std::size_t>(item)];
    }
    for (int item = 0; item < item_count; ++item) {
        if (assignment[static_cast<std::size_t>(item)] >= 0 || parent_agent[static_cast<std::size_t>(item)] < 0) {
            continue;
        }
        if (prices[static_cast<std::size_t>(item)] >= Real{0.5}) {
            continue;
        }
        assignment[static_cast<std::size_t>(item)] = parent_agent[static_cast<std::size_t>(item)];
        child_agents[static_cast<std::size_t>(item)].clear();
    }
    for (int item = 0; item < item_count; ++item) {
        auto& children = child_agents[static_cast<std::size_t>(item)];
        if (assignment[static_cast<std::size_t>(item)] >= 0 || children.size() < 2) {
            continue;
        }
        std::stable_sort(children.begin(), children.end(), [&spend, item](int left, int right) {
            const int64_t a = spend[static_cast<std::size_t>(left)][static_cast<std::size_t>(item)];
            const int64_t b = spend[static_cast<std::size_t>(right)][static_cast<std::size_t>(item)];
            return a != b ? a > b : left < right;
        });
        children.resize(1);
    }

    Links links(static_cast<std::size_t>(user_count));
    for (int item = 0; item < item_count; ++item) {
        if (assignment[static_cast<std::size_t>(item)] >= 0 || parent_agent[static_cast<std::size_t>(item)] < 0) {
            continue;
        }
        if (child_agents[static_cast<std::size_t>(item)].size() != 1) {
            assignment[static_cast<std::size_t>(item)] = parent_agent[static_cast<std::size_t>(item)];
            continue;
        }
        const int owner = parent_agent[static_cast<std::size_t>(item)];
        const int child = child_agents[static_cast<std::size_t>(item)][0];
        links[static_cast<std::size_t>(owner)].emplace_back(child, item);
        links[static_cast<std::size_t>(child)].emplace_back(owner, item);
    }

    std::vector<char> seen(static_cast<std::size_t>(user_count), 0);
    for (int start = 0; start < user_count; ++start) {
        if (seen[static_cast<std::size_t>(start)] || links[static_cast<std::size_t>(start)].empty()) {
            continue;
        }
        std::vector<int> component;
        std::vector<int> stack = {start};
        seen[static_cast<std::size_t>(start)] = 1;
        while (!stack.empty()) {
            const int user = stack.back();
            stack.pop_back();
            component.push_back(user);
            for (const auto& link : links[static_cast<std::size_t>(user)]) {
                if (!seen[static_cast<std::size_t>(link.first)]) {
                    seen[static_cast<std::size_t>(link.first)] = 1;
                    stack.push_back(link.first);
                }
            }
        }
        match_tree(component, links, scaled, assignment);
    }

    for (int item = 0; item < item_count; ++item) {
        if (assignment[static_cast<std::size_t>(item)] >= 0) {
            continue;
        }
        int best = 0;
        for (int user = 1; user < user_count; ++user) {
            if (values[static_cast<std::size_t>(user)][static_cast<std::size_t>(item)] >
                values[static_cast<std::size_t>(best)][static_cast<std::size_t>(item)]) {
                best = user;
            }
        }
        assignment[static_cast<std::size_t>(item)] = best;
    }
    return assignment;
}

std::vector<u128> utilities_of(const Values& values, const std::vector<int>& assignment) {
    std::vector<u128> utilities(values.size(), 0);
    for (std::size_t item = 0; item < assignment.size(); ++item) {
        const auto owner = static_cast<std::size_t>(assignment[item]);
        utilities[owner] += values[owner][item];
    }
    return utilities;
}

bool is_prop1(const Values& values, const std::vector<int>& assignment) {
    const u128 user_count = values.size();
    for (std::size_t user = 0; user < values.size(); ++user) {
        u128 owned = 0;
        u128 total = 0;
        uint64_t extra = 0;
        for (std::size_t item = 0; item < assignment.size(); ++item) {
            const uint64_t value = values[user][item];
            total += value;
            if (static_cast<std::size_t>(assignment[item]) == user) {
                owned += value;
            } else {
                extra = std::max(extra, value);
            }
        }
        if ((owned + extra) * user_count < total) {
            return false;
        }
    }
    return true;
}

void run_batch() {
    std::string line;
    if (!std::getline(std::cin, line)) {
        fail("Unexpected end of input.");
    }
    std::istringstream header(line);
    long long user_count = 0;
    long long item_count = 0;
    std::string extra;
    if (!(header >> user_count >> item_count) || (header >> extra) || user_count < 1 || item_count < 1) {
        fail("Batch header must be two positive integers.");
    }
    Values values(static_cast<std::size_t>(user_count), std::vector<uint64_t>(static_cast<std::size_t>(item_count)));
    for (auto& row : values) {
        if (!std::getline(std::cin, line)) {
            fail("Unexpected end of input.");
        }
        std::istringstream cells(line);
        for (auto& value : row) {
            std::string token;
            if (!(cells >> token) || !parse_u64(token, value)) {
                fail("Each row needs one non-negative integer per item.");
            }
        }
        if (cells >> extra) {
            fail("A row has too many values.");
        }
    }

    const auto started = std::chrono::steady_clock::now();
    const Equilibrium market = spending_restricted_equilibrium(values);
    const std::vector<int> assignment = round_equilibrium(values, market.prices, market.spending);
    const double elapsed_ms =
        std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - started).count();

    std::cout << "assignment";
    for (int owner : assignment) {
        std::cout << ' ' << owner;
    }
    std::cout << "\nutilities";
    for (u128 utility : utilities_of(values, assignment)) {
        std::cout << ' ';
        print_u128(std::cout, utility);
    }
    std::cout << "\ncleared " << (market.cleared ? 1 : 0) << '\n';
    std::cout << "prop1 " << (is_prop1(values, assignment) ? 1 : 0) << '\n';
    std::cout << "delta_bits " << market.bits << '\n';
    std::cout << "halvings " << market.halvings << '\n';
    std::cout.setf(std::ios::fixed);
    std::cout.precision(3);
    std::cout << "ms " << elapsed_ms << '\n';
}

}  // namespace

int main(int argc, char** argv) {
    if (argc == 2 && std::string(argv[1]) == "--batch") {
        run_batch();
        return 0;
    }
    fail("Usage: nsw_approx --batch");
    return 1;
}
