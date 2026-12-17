#include "algorithms.h"
using namespace std;
using Entry = pair<double,int>;
using Heap = priority_queue<Entry,vector<Entry>,greater<Entry>>;
const double INF = numeric_limits<double>::infinity();

Route shortest(const Graph& adj, const Graph& rev, int src, int dest, bool both) {
    auto begin = chrono::steady_clock::now();
    int n = adj.size(), meeting = -1;
    vector<double> dist[2] = {vector<double>(n, INF), vector<double>(n, INF)};
    vector<pair<int,int>> parent[2] = {vector<pair<int,int>>(n), vector<pair<int,int>>(n)};
    Heap pq[2];
    dist[0][src] = dist[1][dest] = 0;
    pq[0].push({0,src});
    pq[1].push({0,dest});
    double best = INF;
    Route result;
    while (!pq[0].empty() && (!both || !pq[1].empty())) {
        if (both && pq[0].top().first + pq[1].top().first >= best) break;
        int side = both && pq[1].top().first < pq[0].top().first;
        auto entry = pq[side].top();
        pq[side].pop();
        int u = entry.second;
        if (entry.first != dist[side][u]) continue;
        (side ? result.backward : result.forward).push_back(u);
        result.order.push_back(side ? -u-1 : u);
        result.offsets.push_back(result.discovered.size());
        if (u == (side ? src : dest)) {
            best = entry.first;
            meeting = u;
            break;
        }
        for (Edge e : (side ? rev : adj)[u]) {
            result.scanned++;
            double d = entry.first + e.w;
            if (d >= dist[side][e.v]) continue;
            if (!isfinite(dist[side][e.v])) result.discovered.push_back(e.v);
            dist[side][e.v] = d;
            parent[side][e.v] = {u,e.id};
            pq[side].push({d,e.v});
            if (both && d + dist[1-side][e.v] < best) {
                best = d + dist[1-side][e.v];
                meeting = e.v;
            }
        }
    }
    if (meeting >= 0) {
        result.distance = best;
        for (int v = meeting; v != src; v = parent[0][v].first)
            result.path.push_back(parent[0][v].second);
        reverse(result.path.begin(), result.path.end());
        for (int v = meeting; v != dest; v = parent[1][v].first)
            result.path.push_back(parent[1][v].second);
    }
    result.ms = chrono::duration<double,milli>(chrono::steady_clock::now()-begin).count();
    return result;
}

vector<double> accessibility(const Graph& rev, const vector<int>& sources) {
    vector<double> dist(rev.size(), INF);
    Heap pq;
    for (int s : sources) if (dist[s] != 0) {
        dist[s] = 0;
        pq.push({0,s});
    }
    while (!pq.empty()) {
        auto entry = pq.top(); pq.pop();
        if (entry.first != dist[entry.second]) continue;
        for (Edge e : rev[entry.second]) {
            double d = entry.first + e.w;
            if (d >= dist[e.v]) continue;
            dist[e.v] = d;
            pq.push({d,e.v});
        }
    }
    for (double& d : dist) if (!isfinite(d)) d = -1;
    return dist;
}

vector<double> importance(const Graph& adj, int m, int samples) {
    int n = adj.size();
    vector<int> sources(n);
    iota(sources.begin(), sources.end(), 0);
    mt19937 rng(42);
    shuffle(sources.begin(), sources.end(), rng);
    vector<double> score(m);
    for (int i = 0; i < min(samples,n); i++) {
        vector<double> dist(n,INF), paths(n), dependency(n);
        vector<vector<pair<int,int>>> parents(n);
        vector<int> order;
        Heap pq;
        int s = sources[i];
        dist[s] = 0; paths[s] = 1; pq.push({0,s});
        while (!pq.empty()) {
            auto entry = pq.top(); pq.pop();
            int u = entry.second;
            if (entry.first != dist[u]) continue;
            order.push_back(u);
            for (Edge e : adj[u]) {
                double d = dist[u] + e.w;
                if (d < dist[e.v]) {
                    dist[e.v] = d; paths[e.v] = 0;
                    parents[e.v].clear();
                    pq.push({d,e.v});
                }
                if (d == dist[e.v]) {
                    paths[e.v] += paths[u];
                    parents[e.v].push_back({u,e.id});
                }
            }
        }
        // Each predecessor receives its share of the shortest paths through v.
        reverse(order.begin(), order.end());
        for (int v : order) for (auto p : parents[v]) {
            double share = paths[p.first] / paths[v] * (1 + dependency[v]);
            dependency[p.first] += share;
            score[p.second] += share;
        }
    }
    for (double& value : score) value *= double(n) / min(samples,n);
    return score;
}

vector<bool> reachable(const Graph& adj, int src) {
    vector<bool> seen(adj.size());
    queue<int> q;
    seen[src] = true; q.push(src);
    while (!q.empty()) {
        int u = q.front(); q.pop();
        for (Edge e : adj[u]) if (!seen[e.v]) { seen[e.v] = true; q.push(e.v); }
    }
    return seen;
}

// Iterative DFS finishing order followed by reverse DFS (Kosaraju).
int components(const Graph& adj, const Graph& rev, bool strong) {
    int n = adj.size(), count = 0;
    vector<bool> seen(n);
    vector<int> order;
    for (int u = 0; u < n; u++) if (!seen[u]) {
        vector<pair<int,size_t>> stack = {{u,0}};
        seen[u] = true;
        while (!stack.empty()) {
            int v = stack.back().first;
            size_t& pos = stack.back().second;
            if (pos == adj[v].size()) { order.push_back(v); stack.pop_back(); continue; }
            int w = adj[v][pos++].v;
            if (!seen[w]) { seen[w] = true; stack.push_back({w,0}); }
        }
    }
    fill(seen.begin(),seen.end(),false);
    reverse(order.begin(),order.end());
    for (int u : order) if (!seen[u]) {
        count++;
        vector<int> stack = {u}; seen[u] = true;
        while (!stack.empty()) {
            int v = stack.back(); stack.pop_back();
            for (const Graph* g : {&rev,&adj}) {
                for (Edge e : (*g)[v]) if (!seen[e.v]) { seen[e.v] = true; stack.push_back(e.v); }
                if (strong) break;
            }
        }
    }
    return count;
}
