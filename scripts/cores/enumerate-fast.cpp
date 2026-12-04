// 快速穷举 k 条线索的全部区域雷数实例（docs/cores-enumeration.md），与 enumerate.cjs 的 classify 逐实例同层。
// 层次只由（钉死集合 P，满空标记 d）决定，P 只由线索值 n 决定：
// 第一遍扫描全部实例，按 n 记录各区域雷数的上下界，得到每个 n 的 P；第二遍按 (P,d) 缓存闭包结果。
// 输出每个形状一行汇总 S，以及每个加权类 (P,d) 的一个代表 W；已有 S 行的形状在重跑时跳过（断点续跑）。
// 编译：c++ -O2 -std=c++17 -pthread -o enumerate-fast enumerate-fast.cpp
// 用法：enumerate-fast <shapes.bin> <clues> <part> <parts> <out.txt> [threads]
#include <cstdio>
#include <cstdint>
#include <cstring>
#include <cstdlib>
#include <vector>
#include <string>
#include <set>
#include <unordered_map>
#include <thread>
#include <mutex>
#include <atomic>
#include <chrono>

static void die(const char*m){fprintf(stderr,"ERROR: %s\n",m);exit(1);}
static const int MAXR=24;
static int K;

struct Shapes {
  int n=0; std::vector<int32_t> roff; std::vector<uint8_t> masks, sizes;
  void load(const char*path){
    FILE*f=fopen(path,"rb"); if(!f)die("open shapes");
    fseek(f,0,SEEK_END); long len=ftell(f); fseek(f,0,SEEK_SET);
    std::vector<uint8_t> b(len);
    if(len<8 || fread(b.data(),1,len,f)!=(size_t)len)die("read shapes"); fclose(f);
    n=*(uint32_t*)&b[0]; size_t off=8; roff.push_back(0);
    for(int i=0;i<n;i++){
      off+=4*K; if(off>=b.size())die("truncated");
      int r=b[off++]; if(r>MAXR)die("too many regions");
      for(int j=0;j<r;j++){masks.push_back(b[off]);sizes.push_back(b[off+1]);off+=2;}
      roff.push_back((int32_t)masks.size());
    }
  }
};

// ±1 证书：存在 w∈{0,±1}^K，使 Q 处 d·c≥1，其余未知区域按 d 的符号约束成立。
static bool pm1Test(const int8_t*W,int codes,const uint8_t*col,int r,const int8_t*d,uint32_t known,int Q){
  for(int code=1;code<codes;code++){
    const int8_t*w=W+code*K; bool ok=true;
    for(int j=0;j<r&&ok;j++){
      if(known>>j&1)continue;
      int c=0; for(int t=0;t<K;t++) if(col[j]>>t&1) c+=w[t];
      ok = j==Q ? d[j]*c>=1 : d[j] ? d[j]*c>=0 : c==0;
    }
    if(ok)return true;
  }
  return false;
}

// 实数证书：与 certificate.js 的 solveLP 第一阶段逐步一致（Bland 规则入基，比值相同取基下标小的行）。
static bool linearTest(const uint8_t*col,int r,const int8_t*d,uint32_t known,int Q){
  int bound[MAXR],nb=0;
  for(int j=0;j<r;j++)if(!(known>>j&1)&&d[j])bound[nb++]=j;
  const int n=2*K+nb; double T[MAXR][2*6+2*MAXR+1]; double rhs[MAXR]; int m=0;
  for(int j=0;j<r;j++){
    if(known>>j&1)continue;
    double row[2*6+MAXR]={0};
    for(int t=0;t<K;t++){int a=col[j]>>t&1;row[t]+=a;row[K+t]-=a;}
    for(int q=0;q<nb;q++)if(bound[q]==j)row[2*K+q]=-d[j];
    rhs[m]=j==Q?d[j]:0;
    const double s=rhs[m]<0?-1:1, width=n+r+1;
    for(int v=0;v<width;v++)T[m][v]=0;
    for(int v=0;v<n;v++)T[m][v]=s*row[v];
    rhs[m]*=s; m++;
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
      double q=T[i][n+m]/T[i][enter];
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

// 由 (P,d) 求层次：0 为 ±1 闭包推完，1 为线性闭包推完，2 为仍需整数推导。
static int layerOf(const int8_t*W,int codes,const uint8_t*col,int r,const int8_t*d,uint32_t P){
  uint32_t known=0;
  for(bool grew=true;grew;){grew=false;
    for(int Q=0;Q<r;Q++)if((P>>Q&1)&&!(known>>Q&1)&&pm1Test(W,codes,col,r,d,known,Q)){known|=1u<<Q;grew=true;}}
  if((known&P)==P)return 0;
  for(bool grew=true;grew;){grew=false;
    for(int Q=0;Q<r;Q++)if((P>>Q&1)&&!(known>>Q&1)&&linearTest(col,r,d,known,Q)){known|=1u<<Q;grew=true;}}
  return (known&P)==P ? 1 : 2;
}

struct Result { long long count[4]={0,0,0,0}; std::vector<std::vector<int>> weighted; };

// 逐个形状穷举。scratch 按线索值编码（9 进制）存各区域雷数上下界。
struct Worker {
  std::vector<uint32_t> stamp; std::vector<uint8_t> lo, hi; std::vector<uint32_t> pinned; uint32_t epoch=0;
  Worker(int keys):stamp(keys,0),lo((size_t)keys*MAXR),hi((size_t)keys*MAXR),pinned(keys){}
  template<class F> static void odometer(int r,const uint8_t*size,int*truth,F f){
    for(int j=0;j<r;j++)truth[j]=0;
    for(;;){f();int j=0;while(j<r&&truth[j]==size[j]){truth[j]=0;j++;}if(j==r)return;truth[j]++;}
  }
  Result run(const Shapes&S,int si,const int8_t*W,int codes){
    const int r=S.roff[si+1]-S.roff[si]; const uint8_t*col=&S.masks[S.roff[si]], *size=&S.sizes[S.roff[si]];
    int truth[MAXR]; ++epoch; std::vector<int> touched;
    auto key=[&]{int k=0;for(int t=K-1;t>=0;t--){int s=0;for(int j=0;j<r;j++)if(col[j]>>t&1)s+=truth[j];k=k*9+s;}return k;};
    odometer(r,size,truth,[&]{
      const int k=key(); uint8_t*l=&lo[(size_t)k*MAXR], *h=&hi[(size_t)k*MAXR];
      if(stamp[k]!=epoch){stamp[k]=epoch;touched.push_back(k);for(int j=0;j<r;j++){l[j]=h[j]=truth[j];}return;}
      for(int j=0;j<r;j++){if(truth[j]<l[j])l[j]=truth[j];if(truth[j]>h[j])h[j]=truth[j];}
    });
    for(int k:touched){uint32_t P=0;const uint8_t*l=&lo[(size_t)k*MAXR],*h=&hi[(size_t)k*MAXR];
      for(int j=0;j<r;j++)if(l[j]==h[j]&&(l[j]==0||l[j]==size[j]))P|=1u<<j;pinned[k]=P;}
    Result res; std::unordered_map<uint64_t,int8_t> memo;
    odometer(r,size,truth,[&]{
      const uint32_t P=pinned[key()];
      if(!P){res.count[3]++;return;}
      int8_t d[MAXR]; uint64_t code=P;
      for(int j=0;j<r;j++){d[j]=truth[j]==size[j]?1:truth[j]==0?-1:0;code=code*3+(d[j]+1);}
      auto it=memo.find(code); int layer;
      if(it==memo.end()){layer=layerOf(W,codes,col,r,d,P);memo.emplace(code,(int8_t)layer);
        if(layer==1)res.weighted.emplace_back(truth,truth+r);}
      else layer=it->second;
      res.count[layer]++;
    });
    return res;
  }
};

int main(int argc,char**argv){
  if(argc<6)die("usage: enumerate-fast shapes.bin clues part parts out.txt [threads]");
  K=atoi(argv[2]); const int part=atoi(argv[3]), parts=atoi(argv[4]);
  if(K<2||K>6||parts<1||part<0||part>=parts)die("bad arguments");
  const int threads=argc>6?atoi(argv[6]):(int)std::thread::hardware_concurrency();
  Shapes S; S.load(argv[1]);
  int codes=1; for(int t=0;t<K;t++)codes*=3;
  std::vector<int8_t> W((size_t)codes*K);
  for(int c=0;c<codes;c++){int x=c;for(int t=0;t<K;t++){const int v=x%3;W[c*K+t]=v==0?0:v==1?1:-1;x/=3;}}
  int keys=1; for(int t=0;t<K;t++)keys*=9;
  std::set<int> done;
  if(FILE*f=fopen(argv[5],"r")){char line[4096];int si;while(fgets(line,sizeof line,f))if(sscanf(line,"S %d",&si)==1)done.insert(si);fclose(f);}
  std::vector<int> todo; for(int i=part;i<S.n;i+=parts)if(!done.count(i))todo.push_back(i);
  FILE*out=fopen(argv[5],"a"); if(!out)die("open output");
  std::mutex lock; std::atomic<size_t> next{0}, finished{0};
  const auto t0=std::chrono::steady_clock::now();
  fprintf(stderr,"part %d/%d: %zu shapes to run, %zu already done, %d threads\n",part,parts,todo.size(),done.size(),threads);
  std::vector<std::thread> pool;
  for(int t=0;t<threads;t++)pool.emplace_back([&]{
    Worker w(keys);
    for(size_t i;(i=next++)<todo.size();){
      const int si=todo[i]; Result res=w.run(S,si,W.data(),codes);
      std::lock_guard<std::mutex> g(lock);
      for(auto&v:res.weighted){fprintf(out,"W %d",si);for(int x:v)fprintf(out," %d",x);fputc('\n',out);}
      fprintf(out,"S %d %lld %lld %lld %lld\n",si,res.count[0],res.count[1],res.count[2],res.count[3]);
      fflush(out);
      const size_t f=++finished;
      if(f%500==0 || f==todo.size()){
        const double s=std::chrono::duration<double>(std::chrono::steady_clock::now()-t0).count();
        fprintf(stderr,"%zu/%zu shapes, %.0fs, eta %.0fs\n",f,todo.size(),s,s/f*(todo.size()-f));
      }
    }
  });
  for(auto&th:pool)th.join();
  fclose(out);
  return 0;
}
