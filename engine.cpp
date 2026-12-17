#include "algorithms.h"
#include <fstream>
#include <iomanip>
#include <iostream>
#include <string>
using namespace std;
template<class T> void printArray(const vector<T>& a) {
    cout << '[';
    for (size_t i=0; i<a.size(); i++) { if(i) cout << ','; cout << a[i]; }
    cout << ']';
}
void printRoute(const Route& r) {
    cout << "{\"cost\":" << r.distance << ",\"ms\":" << r.ms << ",\"scanned\":" << r.scanned;
    cout << ",\"path\":"; printArray(r.path);
    cout << ",\"forward\":"; printArray(r.forward);
    cout << ",\"backward\":"; printArray(r.backward);
    cout << ",\"order\":"; printArray(r.order);
    cout << ",\"offsets\":"; printArray(r.offsets);
    cout << ",\"discovered\":"; printArray(r.discovered); cout << '}';
}
int main(int argc,char** argv) {
    if(argc != 2) return 1;
    string filename = argv[1];
    bool binary = filename.size() >= 4 && filename.substr(filename.size()-4) == ".bin";
    ifstream input(filename, ios::binary);
    int n,m;
    if (binary) {
        input.read(reinterpret_cast<char*>(&n),sizeof(n));
        input.read(reinterpret_cast<char*>(&m),sizeof(m));
    } else input >> n >> m;
    if (!input) return 1;
    string mode; int s,t,edge,a,b,k;
    double length,factor,speed;
    if(!(cin>>mode>>s>>t>>edge>>a>>b>>length>>factor>>speed>>k)) return 1;
    Graph adj(n),rev(n);
    auto add = [&](int u,int v,int id,double w) {
        adj[u].push_back({v,id,w}); rev[v].push_back({u,id,w});
    };
    for(int i=0;i<m;i++) {
        int u,v; double w;
        if (binary) {
            input.read(reinterpret_cast<char*>(&u),sizeof(u));
            input.read(reinterpret_cast<char*>(&v),sizeof(v));
            input.read(reinterpret_cast<char*>(&w),sizeof(w));
        } else input >> u >> v >> w;
        if (!input) return 1;
        if(mode=="importance" && w<=0) return 2;
        add(u,v,i, mode=="traffic" ? w/(speed/3.6) : w);
    }
    cout << setprecision(14);
    if(mode=="importance") { printArray(importance(adj,m,k)); return 0; }
    if(mode=="access") {
        vector<int> sources(k); for(int& v:sources) cin>>v;
        printArray(accessibility(rev,sources)); return 0;
    }
    cout << "{\"baseline\":"; printRoute(shortest(adj,rev,s,t,false));
    if(mode=="compare") { cout << ",\"alternative\":"; printRoute(shortest(adj,rev,s,t,true)); }
    else {
        auto connectivity = [&](const vector<bool>& seen) {
            cout << '[' << count(seen.begin(),seen.end(),true) << ',' << components(adj,rev,false) << ',' << components(adj,rev,true) << ']';
        };
        auto before = reachable(adj,s);
        cout << ",\"before\":"; connectivity(before);
        if(mode=="build") add(a,b,m,length);
        else for(Graph* g : {&adj,&rev}) for(auto& list:*g) {
            if(mode=="close") list.erase(remove_if(list.begin(), list.end(), [&](Edge e){return e.id==edge;}), list.end());
            else for(Edge& e:list) if(e.id==edge) e.w *= factor;
        }
        cout << ",\"alternative\":"; printRoute(shortest(adj,rev,s,t,false));
        auto after = reachable(adj,s);
        cout << ",\"after\":"; connectivity(after);
        vector<int> changed;
        for (int i=0;i<n;i++) if (before[i]!=after[i]) changed.push_back(i);
        cout << ",\"changed\":"; printArray(changed);
    }
    cout << '}';
}

