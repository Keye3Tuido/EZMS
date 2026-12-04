// 按摆法扫描 k 条线索的加权线性核心（docs/cores-enumeration.md），k 不超过 16，区域数不超过 40。
// 每个摆法的判定与 enumerate-fast.cpp 相同：先扫全部区域雷数实例，按线索值求钉死集合 P，再按 (P,d) 缓存层次；
// 线索值改用哈希表索引，±1 证书改用逐条线索赋权的剪枝搜索，因此 k 可以大于 6。
// 摆法来源：--seeds 文件中的已知摆法（exact 全部枚举一遍）、它们走一步的变化（mutate：加、删或挪一条线索），
// 以及随机生长的连通摆法（random）。每个摆法按 8 种对称归一，同一次运行中不重复扫描。
// 输出：每个摆法一行 S <来源> <摆法> <l0> <l1> <l2> <l3> <±1 搜索封顶数> <未输出的加权类数>，每个加权类一行 C <核心文本>
// （未归一，交给 add-block.cjs 复核）。--per-shape n 限制每个摆法输出的加权类数（默认 0 为不限），超出的计入 S 行最后一项；
// 超过 --cap 实例或 40 个区域的摆法记一行 X 后跳过。
// 编译：c++ -O2 -std=c++17 -pthread -o scan scan.cpp
// 用法：scan --seeds <文件> --out <文件> [--mode exact|mixed] [--seconds 600] [--cap 1e8] [--threads 16]
//            [--random 0.1] [--seed 1] [--min-clues 7] [--max-clues 12]
#include <cstdio>
#include <cstdint>
#include <cstring>
#include <cstdlib>
#include <cmath>
#include <vector>
#include <string>
#include <set>
#include <map>
#include <unordered_map>
#include <algorithm>
#include <thread>
#include <mutex>
#include <atomic>
#include <chrono>
#include <random>

static void die(const char*m){fprintf(stderr,"ERROR: %s\n",m);exit(1);}
static const int MAXK=16, MAXR=40;
typedef std::vector<std::pair<int,int>> Clues;
static const int ring[8][2]={{-1,-1},{0,-1},{1,-1},{-1,0},{1,0},{-1,1},{0,1},{1,1}};
static const int sym[8][4]={{1,0,0,1},{0,1,-1,0},{-1,0,0,-1},{0,-1,1,0},{-1,0,0,1},{1,0,0,-1},{0,1,1,0},{0,-1,-1,0}};

// 摆法的对称归一键，与 shapeKey 相同：每种对称下平移到原点、排序坐标，取字典序最小者。
static std::string shapeKey(const Clues&c){
  std::string best;
  for(int s=0;s<8;s++){
    std::vector<std::pair<int,int>> q;
    int mx=1<<30,my=1<<30;
    for(auto [x,y]:c){int a=sym[s][0]*x+sym[s][1]*y,b=sym[s][2]*x+sym[s][3]*y;q.push_back({a,b});mx=std::min(mx,a);my=std::min(my,b);}
    std::vector<std::string> parts;
    for(auto&[a,b]:q)parts.push_back(std::to_string(a-mx)+","+std::to_string(b-my));
    std::sort(parts.begin(),parts.end());
    std::string k; for(size_t i=0;i<parts.size();i++){if(i)k+=';';k+=parts[i];}
    if(best.empty()||k<best)best=k;
  }
  return best;
}

// 两条线索相距不超过 2 才算相连；摆法必须连通。
static bool connected(const Clues&c){
  if(c.empty())return false;
  std::vector<int> seen(c.size(),0),stack={0}; seen[0]=1; size_t n=1;
  while(!stack.empty()){int i=stack.back();stack.pop_back();
    for(size_t j=0;j<c.size();j++)if(!seen[j]&&abs(c[i].first-c[j].first)<=2&&abs(c[i].second-c[j].second)<=2){seen[j]=1;n++;stack.push_back(j);}}
  return n==c.size();
}

struct Shape { Clues clues; std::vector<uint32_t> mask; std::vector<int> size; std::vector<std::vector<std::pair<int,int>>> cells; double instances=1; };

// 区域：非线索格按覆盖它的线索集合分组，顺序为按线索、邻格顺序首次出现。
static Shape regionsOf(const Clues&c){
  Shape s; s.clues=c;
  std::set<std::pair<int,int>> clueSet(c.begin(),c.end());
  std::map<std::pair<int,int>,uint32_t> owner; std::vector<std::pair<int,int>> order;
  for(size_t t=0;t<c.size();t++)for(auto&d:ring){std::pair<int,int> p={c[t].first+d[0],c[t].second+d[1]};
    if(clueSet.count(p))continue; auto it=owner.find(p);
    if(it==owner.end()){owner[p]=1u<<t;order.push_back(p);} else it->second|=1u<<t;}
  std::map<uint32_t,int> index;
  for(auto&p:order){uint32_t m=owner[p];auto it=index.find(m);
    if(it==index.end()){index[m]=(int)s.mask.size();s.mask.push_back(m);s.size.push_back(0);s.cells.push_back({});it=index.find(m);}
    s.size[it->second]++; s.cells[it->second].push_back(p);}
  for(int z:s.size)s.instances*=z+1;
  return s;
}

// ±1 证书：逐条线索赋权 {0,1,-1}，区域在其最后一条线索赋权后检查。
struct Pm1 {
  int K,r; const uint32_t*mask; const int8_t*d; uint64_t knownSet; int Q;
  int closeAt[MAXK][MAXR], closeCount[MAXK]; int8_t w[MAXK]; long nodes;
  bool known(int j)const{return knownSet>>j&1;}
  bool ok(int j)const{int c=0;for(int t=0;t<K;t++)if(mask[j]>>t&1)c+=w[t];
    return j==Q?d[j]*c>=1:d[j]?d[j]*c>=0:c==0;}
  bool dfs(int t){
    if(++nodes>5000000)return false;
    if(t==K)return true;
    static const int8_t vals[3]={0,1,-1};
    for(int v=0;v<3;v++){w[t]=vals[v];bool good=true;
      for(int i=0;i<closeCount[t]&&good;i++)good=ok(closeAt[t][i]);
      if(good&&dfs(t+1))return true;}
    w[t]=0; return false;
  }
  bool test(){
    for(int t=0;t<K;t++)closeCount[t]=0;
    for(int j=0;j<r;j++){if(known(j))continue;int last=0;for(int t=0;t<K;t++)if(mask[j]>>t&1)last=t;closeAt[last][closeCount[last]++]=j;}
    nodes=0; return dfs(0);
  }
  bool capped()const{return nodes>5000000;}
};

// 实数证书：与 enumerate-fast.cpp 相同的单纯形第一阶段（Bland 规则，比值相同取基下标小的行）。
static bool linearTest(int K,const uint32_t*mask,int r,const int8_t*d,uint64_t known,int Q){
  int bound[MAXR],nb=0;
  for(int j=0;j<r;j++)if(!(known>>j&1)&&d[j])bound[nb++]=j;
  const int n=2*K+nb; static thread_local double T[MAXR][2*MAXK+2*MAXR+1]; double rhs[MAXR]; int m=0;
  for(int j=0;j<r;j++){
    if(known>>j&1)continue;
    rhs[m]=j==Q?d[j]:0; const double s=rhs[m]<0?-1:1; rhs[m]*=s;
    for(int v=0;v<n+r+1;v++)T[m][v]=0;
    for(int t=0;t<K;t++){const int a=mask[j]>>t&1;T[m][t]+=s*a;T[m][K+t]-=s*a;}
    for(int q=0;q<nb;q++)if(bound[q]==j)T[m][2*K+q]=-s*d[j];
    m++;
  }
  if(!m)return true;
  const int width=n+m+1; const double EPS=1e-9;
  for(int i=0;i<m;i++){T[i][n+i]=1;T[i][n+m]=rhs[i];}
  int basis[MAXR]; for(int i=0;i<m;i++)basis[i]=n+i;
  for(int it=0;it<20000;it++){
    int enter=-1;
    for(int j=0;j<n+m&&enter<0;j++){
      bool in=false; for(int i=0;i<m;i++)if(basis[i]==j){in=true;break;}
      if(in)continue;
      double red=j>=n?1:0; for(int i=0;i<m;i++)if(basis[i]>=n)red-=T[i][j];
      if(red<-EPS)enter=j;
    }
    if(enter<0)break;
    int leave=-1; double best=1e300;
    for(int i=0;i<m;i++)if(T[i][enter]>EPS){
      const double q=T[i][n+m]/T[i][enter];
      if(q<best-EPS || (q<=best+EPS && leave>=0 && basis[i]<basis[leave])){best=q;leave=i;}
    }
    if(leave<0)return false;
    const double p=T[leave][enter];
    for(int j=0;j<width;j++)T[leave][j]/=p;
    for(int i=0;i<m;i++)if(i!=leave && (T[i][enter]>EPS||T[i][enter]<-EPS)){
      const double f=T[i][enter]; for(int j=0;j<width;j++)T[i][j]-=f*T[leave][j];
    }
    basis[leave]=enter;
  }
  double infeasible=0; for(int i=0;i<m;i++)if(basis[i]>=n)infeasible+=T[i][n+m];
  return infeasible<=1e-7;
}

// 由 (P,d) 求层次。±1 搜索达到节点上限时没有搜完，保守地按 ±1 计（不输出为加权核心），并计入 capped。
static int layerOf(int K,const uint32_t*mask,int r,const int8_t*d,uint64_t P,bool&capped){
  Pm1 pm{K,r,mask,d,0,0}; uint64_t known=0; capped=false;
  for(bool grew=true;grew;){grew=false;
    for(int Q=0;Q<r;Q++)if((P>>Q&1)&&!(known>>Q&1)){pm.knownSet=known;pm.Q=Q;
      if(pm.test()){known|=1ull<<Q;grew=true;} else if(pm.capped()) capped=true;}}
  if((known&P)==P || capped)return 0;
  for(bool grew=true;grew;){grew=false;
    for(int Q=0;Q<r;Q++)if((P>>Q&1)&&!(known>>Q&1)&&linearTest(K,mask,r,d,known,Q)){known|=1ull<<Q;grew=true;}}
  return (known&P)==P ? 1 : 2;
}

// 开放寻址哈希表：键为 64 位整数（或三个 64 位整数），值为下标。
struct Table {
  std::vector<uint64_t> keys; std::vector<int32_t> vals; size_t used=0, mask=0;
  void reset(size_t cap){size_t n=1024;while(n<cap*2)n<<=1;keys.assign(n,0);vals.assign(n,-1);used=0;mask=n-1;}
  static uint64_t mix(uint64_t x){x^=x>>33;x*=0xff51afd7ed558ccdULL;x^=x>>33;x*=0xc4ceb9fe1a85ec53ULL;return x^(x>>33);}
  int32_t* find(uint64_t k,bool insert){
    if(insert && (used+1)*2>keys.size()){std::vector<uint64_t> ok=keys;std::vector<int32_t> ov=vals;reset(keys.size());
      for(size_t i=0;i<ok.size();i++)if(ov[i]>=0)*find(ok[i],true)=ov[i];}
    for(size_t h=mix(k)&mask;;h=(h+1)&mask){
      if(vals[h]<0){if(!insert)return nullptr;keys[h]=k;used++;return &vals[h];}
      if(keys[h]==k)return &vals[h];
    }
  }
};

// (P,满,空) 类表：开放寻址，按哈希定位、按三元组原值比对，哈希相同的不同类各占一格。
struct ClassTable {
  struct Key { uint64_t P,full,empty; bool operator==(const Key&o)const{return P==o.P&&full==o.full&&empty==o.empty;} };
  std::vector<Key> keys; std::vector<int32_t> vals; size_t used=0, mask=0;
  void reset(size_t cap){size_t n=1024;while(n<cap*2)n<<=1;keys.assign(n,{0,0,0});vals.assign(n,-1);used=0;mask=n-1;}
  static uint64_t hash(const Key&k){return Table::mix(k.P)^Table::mix(k.full*0x9e3779b97f4a7c15ULL)^Table::mix(k.empty+0x632be59bd9b4e019ULL);}
  int32_t* find(const Key&k){
    if((used+1)*2>keys.size()){std::vector<Key> ok=keys;std::vector<int32_t> ov=vals;reset(keys.size());
      for(size_t i=0;i<ok.size();i++)if(ov[i]>=0)*find(ok[i])=ov[i];}
    for(size_t h=hash(k)&mask;;h=(h+1)&mask){
      if(vals[h]<0){keys[h]=k;used++;return &vals[h];}
      if(keys[h]==k)return &vals[h];
    }
  }
};

struct Result { long long count[4]={0,0,0,0}; long long capped=0, omitted=0; std::vector<std::string> cores; };

static std::string coreText(const Shape&s,const int*truth){
  std::vector<std::tuple<int,int,char>> pts;
  for(auto [x,y]:s.clues)pts.push_back({x,y,'0'});
  for(size_t j=0;j<s.cells.size();j++)for(size_t i=0;i<s.cells[j].size();i++)
    pts.push_back({s.cells[j][i].first,s.cells[j][i].second,(int)i<truth[j]?'*':'.'});
  int mx=1<<30,my=1<<30,Mx=-(1<<30),My=-(1<<30);
  for(auto&[x,y,c]:pts){mx=std::min(mx,x);my=std::min(my,y);Mx=std::max(Mx,x);My=std::max(My,y);}
  std::vector<std::string> grid(My-my+1,std::string(Mx-mx+1,' '));
  for(auto&[x,y,c]:pts)grid[y-my][x-mx]=c;
  std::string out;
  for(size_t i=0;i<grid.size();i++){std::string row=grid[i];while(!row.empty()&&row.back()==' ')row.pop_back();if(i)out+='/';out+=row;}
  return out;
}

// 一个摆法的全部实例：第一遍按线索值求各区域雷数上下界，第二遍按 (P,满,空) 缓存层次。
struct Scanner {
  size_t perShape=0;
  Table byN; ClassTable byClass; std::vector<uint8_t> lo, hi; std::vector<uint64_t> pinned; std::vector<int8_t> layers;
  Result run(const Shape&s){
    const int K=(int)s.clues.size(), r=(int)s.mask.size(); Result res;
    uint64_t delta[MAXR]; for(int j=0;j<r;j++){delta[j]=0;for(int t=0;t<K;t++)if(s.mask[j]>>t&1)delta[j]+=1ull<<(4*t);}
    int truth[MAXR];
    auto odometer=[&](auto f){
      uint64_t key=0; for(int j=0;j<r;j++)truth[j]=0;
      for(;;){f(key);int j=0;
        while(j<r&&truth[j]==s.size[j]){key-=delta[j]*s.size[j];truth[j]=0;j++;}
        if(j==r)return; truth[j]++; key+=delta[j];}
    };
    byN.reset(4096); lo.clear(); hi.clear();
    odometer([&](uint64_t key){
      int32_t*v=byN.find(key,true);
      if(*v<0){*v=(int32_t)(lo.size()/r);for(int j=0;j<r;j++){lo.push_back(truth[j]);hi.push_back(truth[j]);}return;}
      uint8_t*l=&lo[(size_t)*v*r],*h=&hi[(size_t)*v*r];
      for(int j=0;j<r;j++){if(truth[j]<l[j])l[j]=truth[j];if(truth[j]>h[j])h[j]=truth[j];}
    });
    const size_t groups=lo.size()/r; pinned.assign(groups,0);
    for(size_t g=0;g<groups;g++)for(int j=0;j<r;j++){const int a=lo[g*r+j],b=hi[g*r+j];if(a==b&&(a==0||a==s.size[j]))pinned[g]|=1ull<<j;}
    byClass.reset(4096); layers.clear();
    odometer([&](uint64_t key){
      const uint64_t P=pinned[*byN.find(key,false)];
      if(!P){res.count[3]++;return;}
      uint64_t full=0,empty=0; int8_t d[MAXR];
      for(int j=0;j<r;j++){d[j]=truth[j]==s.size[j]?1:truth[j]==0?-1:0;if(d[j]>0)full|=1ull<<j;else if(d[j]<0)empty|=1ull<<j;}
      int32_t*v=byClass.find({P,full,empty});
      if(*v<0){bool capped=false;const int layer=layerOf(K,s.mask.data(),r,d,P,capped);
        *v=(int32_t)layers.size();layers.push_back((int8_t)layer);
        if(capped)res.capped++;
        if(layer==1){if(!perShape || res.cores.size()<perShape)res.cores.push_back(coreText(s,truth));else res.omitted++;}}
      res.count[layers[*v]]++;
    });
    byN=Table(); byClass=ClassTable(); std::vector<uint8_t>().swap(lo); std::vector<uint8_t>().swap(hi);
    std::vector<uint64_t>().swap(pinned); std::vector<int8_t>().swap(layers);
    return res;
  }
};

struct Options { std::string seeds, out, mode="mixed"; double seconds=600, cap=1e8, randomShare=.1; int threads=0, seed=1, minClues=7, maxClues=12, perShape=0; };

static Clues parseClues(const std::string&line){
  Clues c; size_t i=0;
  while(i<line.size()){int x,y,n;if(sscanf(line.c_str()+i,"%d,%d%n",&x,&y,&n)!=2)break;c.push_back({x,y});i+=n;if(i<line.size()&&line[i]==';')i++;}
  return c;
}

// 一步变化：在现有线索 2 格内加一条，或删去一条后仍连通。
static void neighbors(const Clues&c,int minClues,int maxClues,std::vector<Clues>&out){
  std::set<std::pair<int,int>> has(c.begin(),c.end());
  if((int)c.size()<maxClues){std::set<std::pair<int,int>> cand;
    for(auto [x,y]:c)for(int a=-2;a<=2;a++)for(int b=-2;b<=2;b++)if((a||b)&&!has.count({x+a,y+b}))cand.insert({x+a,y+b});
    for(auto&p:cand){Clues n=c;n.push_back(p);out.push_back(n);}}
  if((int)c.size()>minClues)for(size_t i=0;i<c.size();i++){Clues n=c;n.erase(n.begin()+i);if(connected(n))out.push_back(n);}
}

static Clues randomShape(std::mt19937_64&g,int k){
  Clues c={{0,0}}; std::set<std::pair<int,int>> has={{0,0}};
  while((int)c.size()<k){auto [x,y]=c[g()%c.size()];std::pair<int,int> p={x+(int)(g()%5)-2,y+(int)(g()%5)-2};
    if(!has.count(p)){has.insert(p);c.push_back(p);}}
  return c;
}

int main(int argc,char**argv){
  Options o;
  for(int i=1;i+1<argc;i+=2){std::string a=argv[i],v=argv[i+1];
    if(a=="--seeds")o.seeds=v; else if(a=="--out")o.out=v; else if(a=="--mode")o.mode=v;
    else if(a=="--seconds")o.seconds=atof(v.c_str()); else if(a=="--cap")o.cap=atof(v.c_str());
    else if(a=="--threads")o.threads=atoi(v.c_str()); else if(a=="--random")o.randomShare=atof(v.c_str());
    else if(a=="--seed")o.seed=atoi(v.c_str()); else if(a=="--min-clues")o.minClues=atoi(v.c_str());
    else if(a=="--max-clues")o.maxClues=atoi(v.c_str()); else if(a=="--per-shape")o.perShape=atoi(v.c_str()); else die(("unknown option "+a).c_str());}
  if(o.out.empty())die("usage: scan --seeds file --out file [--mode exact|mixed] [--seconds s] [--cap n] [--threads n]");
  if(o.mode!="exact"&&o.mode!="mixed")die("mode must be exact or mixed");
  if(o.maxClues>MAXK)die("max-clues too large");
  if(!o.threads)o.threads=(int)std::thread::hardware_concurrency();
  // 断点续跑：已有 S／X 行的摆法不再扫描。
  std::set<std::string> seen;
  if(FILE*f=fopen(o.out.c_str(),"r")){char line[8192],src[32],key[8000];
    while(fgets(line,sizeof line,f))if((line[0]=='S'||line[0]=='X')&&sscanf(line+2,"%31s %7999s",src,key)==2)seen.insert(key);fclose(f);}
  std::vector<std::pair<std::string,Clues>> queue;
  if(!o.seeds.empty()){FILE*f=fopen(o.seeds.c_str(),"r");if(!f)die("open seeds");char line[8192];
    while(fgets(line,sizeof line,f)){Clues c=parseClues(line);if((int)c.size()>MAXK||c.size()<2||!connected(c))continue;
      const std::string k=shapeKey(c);if(seen.insert(k).second)queue.push_back({"exact",c});}fclose(f);}
  FILE*out=fopen(o.out.c_str(),"a"); if(!out)die("open output");
  std::mutex lock; size_t next=0; std::atomic<long> done{0}, found{0}, skipped{0};
  std::mt19937_64 g(o.seed);
  const auto t0=std::chrono::steady_clock::now();
  auto elapsed=[&]{return std::chrono::duration<double>(std::chrono::steady_clock::now()-t0).count();};
  fprintf(stderr,"%zu seed shapes, %zu already done, %d threads\n",queue.size(),seen.size()-queue.size(),o.threads);
  // 取下一个摆法：先跑种子与变化；mixed 模式下队列空了或按比例插入随机摆法。
  auto take=[&](std::pair<std::string,Clues>&item)->bool{
    std::lock_guard<std::mutex> l(lock);
    if(elapsed()>o.seconds)return false;
    const bool wantRandom=o.mode=="mixed" && (next>=queue.size() || std::uniform_real_distribution<>(0,1)(g)<o.randomShare);
    if(!wantRandom){if(next>=queue.size())return false;item=queue[next++];return true;}
    for(int t=0;t<1000;t++){Clues c=randomShape(g,o.minClues+(int)(g()%(o.maxClues-o.minClues+1)));
      const std::string k=shapeKey(c);if(seen.insert(k).second){item={"random",c};return true;}}
    return false;
  };
  std::vector<std::thread> pool;
  for(int t=0;t<o.threads;t++)pool.emplace_back([&]{
    Scanner sc; sc.perShape=(size_t)o.perShape; std::pair<std::string,Clues> item;
    while(take(item)){
      const Shape s=regionsOf(item.second); const std::string key=shapeKey(item.second);
      if((int)s.mask.size()>MAXR || s.instances>o.cap){std::lock_guard<std::mutex> l(lock);
        fprintf(out,"X %s %s %.0f %zu\n",item.first.c_str(),key.c_str(),s.instances,s.mask.size());fflush(out);skipped++;continue;}
      const Result res=sc.run(s);
      std::vector<Clues> more; if(o.mode=="mixed"&&!res.cores.empty())neighbors(item.second,o.minClues,o.maxClues,more);
      std::lock_guard<std::mutex> l(lock);
      for(auto&c:res.cores)fprintf(out,"C %s\n",c.c_str());
      fprintf(out,"S %s %s %lld %lld %lld %lld %lld %lld\n",item.first.c_str(),key.c_str(),res.count[0],res.count[1],res.count[2],res.count[3],res.capped,res.omitted);
      fflush(out);
      for(auto&c:more){const std::string k=shapeKey(c);if(seen.insert(k).second)queue.push_back({"mutate",c});}
      found+=res.cores.size();
      const long n=++done;
      if(n%200==0)fprintf(stderr,"%ld shapes, %ld weighted classes, %ld skipped, queue %zu, %.0fs\n",n,(long)found,(long)skipped,queue.size()-next,elapsed());
    }
  });
  for(auto&th:pool)th.join();
  fclose(out);
  fprintf(stderr,"done: %ld shapes, %ld weighted classes, %ld skipped, %zu queued left, %.0fs\n",(long)done,(long)found,(long)skipped,queue.size()-next,elapsed());
  return 0;
}
