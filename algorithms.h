#pragma once
#include <algorithm>
#include <chrono>
#include <cmath>
#include <limits>
#include <numeric>
#include <queue>
#include <random>
#include <utility>
#include <vector>

struct Edge { int v, id; double w; };
using Graph = std::vector<std::vector<Edge>>;
struct Route {
    double distance = -1, ms = 0;
    int scanned = 0;
    std::vector<int> path, forward, backward, order, offsets, discovered;
};
Route shortest(const Graph&, const Graph&, int, int, bool);
std::vector<double> accessibility(const Graph&, const std::vector<int>&);
std::vector<double> importance(const Graph&, int, int);
std::vector<bool> reachable(const Graph&, int);
int components(const Graph&, const Graph&, bool);
