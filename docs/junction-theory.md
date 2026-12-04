# 集合摆法与线索拼接的理论

本文为线索拼接算法提供数学依据。第 2 节研究单个集合摆法；第 3 节给出任意公开状态的结构性质；第 4 节在二部结构下精确刻画钉死与最少线索数，包括总雷数；第 5 节研究含三集合以上区域的零件、全幺模结构、推导证书、总雷数补偿、最少线索数算法与一般结构；第 6 节研究跨步骤的串联与对求解器的要求；第 7 节给出几何可实现的必要条件；第 8 节汇总可直接用于生成的拼接规则；第 9 节列出尚未解决的问题。

相关文件：摆法表 `engine/junction-table.js` 由 `scripts/build-junction-table.cjs` 生成；`scripts/junction-flow.cjs` 实现第 4 节的判据；`scripts/junction-parts.cjs` 实现第 5 节的零件枚举；`scripts/junction-lp.cjs` 实现 §5.6 的证书规划；证伪检验见 `test/junction-table.test.cjs` 与 `test/junction-theory/`。

## 1 约定

### 1.1 证明方法

- 关于任意公开状态的命题，以数学推导为唯一证据。测试中的随机穷举只用于寻找反例；未发现反例不构成证明。
- 关于有限对象的命题（如摆法的种数），先证明所枚举的定义域完整，再对其中每个元素做精确计算。定义域完整且计算精确时，枚举本身即为证明。

### 1.2 记号

- 格以坐标 $p=(p_x,p_y)\in\mathbb{Z}^2$ 表示。两格的距离为 $d(p,q)=\max(\lvert p_x-q_x\rvert,\lvert p_y-q_y\rvert)$，$d(p,q)=1$ 时称二者相邻。$N(p)=\{q:d(p,q)=1\}$ 为 $p$ 的八邻域。
- **公开状态**由线索集 $C$、未开格集 $U$ 和数值 $(n_t)_{t\in C}$ 组成。每条线索 $t\in C$ 是一个已开格，$n_t$ 为它显示的数字减去相邻的已确认雷数。已确认的雷不属于 $U$。总雷数减去已确认雷数记为 $M$，并视为一条线索 $t_0$；令 $\overline{C}=C\cup\{t_0\}$。第 6 节之前不考虑已确认但尚未打开的安全格。
- **条件**：线索 $t\in C$ 的条件为 $\sum_{u\in N(t)\cap U}x_u=n_t$，$t_0$ 的条件为 $\sum_{u\in U}x_u=M$。**布局**指向量 $x\in\{0,1\}^U$。布局满足 $X\subseteq\overline{C}$，指它满足 $X$ 中的每个条件。真实布局 $x^*$ 满足 $\overline{C}$ 的全部条件。
- **钉死**：$X\subseteq\overline{C}$ 钉死格 $u\in U$，指满足 $X$ 的所有布局在 $u$ 上取值相同；由于 $x^*$ 满足 $X$，该值即 $x^*_u$。若 $\overline{C}$ 钉死 $u$，定义最少线索数
  $$\mu(u)=\min\{\lvert X\rvert:\ X\subseteq\overline{C},\ X\text{ 钉死 }u\}；$$
  若 $C$ 钉死 $u$，把 $X$ 限定为 $C$ 的子集所得的最小值记为 $\mu_C(u)$。显然 $\mu(u)\le\mu_C(u)$。
- **区域**：$\operatorname{own}(u)=N(u)\cap C$ 称为格 $u$ 的拥有者集。对 $S\subseteq C$ 令 $R_S=\{u\in U:\operatorname{own}(u)=S\}$。非空的 $R_S$ 称为区域；$\lvert S\rvert=k$ 时称为 $k$ 集合区域；$S=\varnothing$ 时称为外部区域。区域雷数为 $c_R(x)=\sum_{u\in R}x_u$，真实值记为 $c^*_R$。
- **模块**：对线索集 $S$，模块 $S$ 指只以 $S$ 为线索的状态，其未开格为 $\bigcup_{t\in S}N(t)\setminus S$，区域按 $\operatorname{own}$ 划分。设模块 $S$ 有 $r$ 个区域，其关联矩阵 $A\in\{0,1\}^{k\times r}$ 定义为：$A_{tR}=1$ 当且仅当 $t$ 拥有 $R$。

### 1.3 矩阵表示与全幺模

**关联矩阵**：把公开状态的区域编号为 $R_1,\dots,R_r$，对 $X\subseteq\overline{C}$ 定义 $A_X\in\{0,1\}^{X\times r}$：$t\in X\cap C$ 时，$(A_X)_{tj}=1$ 当且仅当 $t$ 拥有 $R_j$；$t_0$ 的行全为 $1$。由定理 2，$X$ 的全部条件等价于
$$A_Xc=n_X,\qquad 0\le c\le\lvert\cdot\rvert,\qquad c\in\mathbb{Z}^r,$$
其中 $c$ 为区域雷数向量，$\lvert\cdot\rvert$ 为区域格数组成的向量。这就是扫雷局面对应的矩阵：行是线索（及总雷数），列是区域，元素表示「该线索是否覆盖该区域」。例如两条线索 $a$、$b$ 共盖 2 格、各自另有 3 格私有格时，区域为 $R_{\{a\}},R_{\{a,b\}},R_{\{b\}}$，
$$A_{\{a,b\}}=\begin{pmatrix}1&1&0\\0&1&1\end{pmatrix},\qquad\lvert\cdot\rvert=(3,2,3)^{\mathsf T}。$$

**全幺模**：整数矩阵称为全幺模（totally unimodular），若它的每个方子矩阵的行列式都属于 $\{-1,0,1\}$。本文用到以下标准事实：

1. 全幺模矩阵的元素都属于 $\{-1,0,1\}$；删去行或列、重复行或列、行或列取负、转置、并上单位矩阵的行或列，都保持全幺模。
2. **Hoffman–Kruskal 定理**：$M$ 全幺模、$b$ 为整数向量时，多面体 $\{x:Mx\le b\}$ 的每个非空面都含整数点；特别地，有界时其顶点都是整数点。
3. **Ghouila-Houri 判据**：0/1 矩阵全幺模，当且仅当对每个行子集都能给各行赋 $\pm1$，使每一列的加权和属于 $\{-1,0,1\}$。`scripts/junction-parts.cjs` 用它判定全幺模。
4. 二部图的点边关联矩阵全幺模。

上例中的 $A_{\{a,b\}}$ 全幺模：它的 $1\times1$ 子式属于 $\{0,1\}$，三个 $2\times2$ 子式依次为 $1$、$1$、$1$。$A_X$ 的列也可只按 $\operatorname{own}(u)\cap X$ 划分；两种做法的矩阵只相差重复的列，由事实 1，二者同为或同不为全幺模。

### 引理 B（全幺模矩阵核空间的初等向量）

称非零向量 $g\in\ker M$ 为初等向量，若不存在支撑严格更小的非零核向量。称 $g$ 与 $\delta$ 同号，若 $g_j\ne0$ 时 $g_j\delta_j>0$。

**命题**：(i) 若 $M$ 全幺模，则 $\ker M$ 的每个初等向量都是某个 $\{0,\pm1\}$ 向量的实数倍。(ii)（Rockafellar，1969）任意实矩阵 $M$ 与 $\delta\in\ker M$，$\delta$ 都可写成有限个与它同号的初等向量的正系数和。

**证明**：(i) 设 $g$ 的支撑为 $T$，$M_T$ 为 $M$ 中 $T$ 对应的列。由支撑的极小性，$\ker M_T$ 是一维的，故 $\operatorname{rank}M_T=\lvert T\rvert-1$。取 $M_T$ 中 $\lvert T\rvert-1$ 个线性无关的行，组成矩阵 $M'$。令 $h_i=(-1)^i\det M'_{(i)}$，其中 $M'_{(i)}$ 为删去第 $i$ 列所得的方阵；由 Cramer 法则 $M'h=0$，且 $h\ne0$。$\ker M'=\ker M_T$ 是一维的，故 $g_T$ 是 $h$ 的实数倍；由全幺模性 $h\in\{0,\pm1\}^T$。(ii) 见 R. T. Rockafellar，「The elementary vectors of a subspace of $\mathbb{R}^N$」，收入 R. C. Bose、T. A. Dowling 编，*Combinatorial Mathematics and Its Applications*，University of North Carolina Press，1969，104–127。该文集无 DOI，页码未能在线核对。∎

## 2 单个摆法

### 定理 1（摆法的完全枚举）

**命题**：(i) 若 $R_S\ne\varnothing$ 且 $\lvert S\rvert=k\ge1$，则存在 $g\in\mathbb{Z}^2$ 使 $S-g\subseteq N(0)$。(ii) 反之，对 $N(0)$ 的每个非空子集 $S$，在模块 $S$ 中有 $0\in R_S$。

**证明**：(i) 取 $u\in R_S$，则 $S=\operatorname{own}(u)\subseteq N(u)$，令 $g=u$ 即可。(ii) $S\subseteq N(0)$ 而 $0\notin N(0)$，故 $0$ 不是线索；$S$ 中每格都与 $0$ 相邻，故在模块 $S$ 中 $\operatorname{own}(0)=S$。∎

由定理 1，含非空 $k$ 集合区域的数字摆法，在平移与二面体群 $D_4$ 生成的变换群下的等价类，与 $N(0)$ 的非空子集在同一变换群下的等价类一一对应。$N(0)$ 共有 $2^8-1=255$ 个非空子集。脚本为每个子集计算标准形：对 8 种 $D_4$ 变换分别平移到最小坐标为 $0$，取字典序最小的坐标串。所得等价类共 47 个，按 $k=1,\dots,8$ 依次为 1、5、9、13、10、6、2、1 个。测试另从 $3\times3$ 方框的 $2^9-1=511$ 个子集出发，保留存在共同覆盖格的子集，得到相同的 47 类。

### 定理 2（区域内格的可交换性）

设 $X\subseteq\overline{C}$，$\mathcal{Q}$ 是 $U$ 的一个划分，使每条 $t\in X\cap C$ 的 $N(t)\cap U$ 都是 $\mathcal{Q}$ 中若干类之并。$\mathcal{Q}$ 可取全体区域（§1.2），也可取按 $\operatorname{own}(u)\cap X$ 划分所得的更粗的划分。对 $Q\in\mathcal{Q}$ 记 $c_Q(x)=\sum_{u\in Q}x_u$。

**命题**：

1. 布局 $x$ 是否满足 $X$ 只取决于 $(c_Q(x))_{Q\in\mathcal{Q}}$：$t\in X\cap C$ 的条件为 $\sum_{Q\subseteq N(t)}c_Q=n_t$，$t_0$ 的条件为 $\sum_{Q}c_Q=M$。
2. 令
   $$F_X=\{c\in\mathbb{Z}^{\mathcal{Q}}:\ 0\le c_Q\le\lvert Q\rvert,\ c\text{ 满足 }X\text{ 的条件}\}。$$
   满足 $X$ 的布局恰为 $(c_Q(x))_Q\in F_X$ 的布局，每个 $c\in F_X$ 恰对应 $\prod_Q\binom{\lvert Q\rvert}{c_Q}$ 个布局。
3. 设 $u\in Q$。$X$ 钉死 $u$，当且仅当 $F_X$ 中所有 $c$ 都满足 $c_Q=0$，或都满足 $c_Q=\lvert Q\rvert$。

**证明**：1. 对 $t\in X\cap C$，每个类要么含于 $N(t)$，要么与 $N(t)$ 不交，故 $\sum_{u\in N(t)\cap U}x_u=\sum_{Q\subseteq N(t)}c_Q(x)$。$t_0$ 的情形显然。2. 由 1 立得；给定 $c$ 时各类独立地选出 $c_Q$ 个雷格。3. 若 $F_X$ 中某个 $c$ 满足 $0<c_Q<\lvert Q\rvert$，则在 $Q$ 中选 $c_Q$ 个雷格时既可含 $u$ 也可不含 $u$，得到两个满足 $X$ 且 $x_u$ 不同的布局。若存在 $c,c'\in F_X$ 使 $c_Q<c'_Q$，则 $c'_Q\ge1$、$c_Q\le\lvert Q\rvert-1$，取 $c'$ 可令 $x_u=1$，取 $c$ 可令 $x_u=0$。以上两种情况 $u$ 都未被钉死。其余情况下 $c_Q$ 在 $F_X$ 上恒为 $0$ 或恒为 $\lvert Q\rvert$，$Q$ 中每格在所有满足 $X$ 的布局里取同一值。∎

### 定理 3（区域容量的上界）

令 $\operatorname{Common}(S)=\{u\in\mathbb{Z}^2\setminus S:\ S\subseteq N(u)\}$。

**命题**：对任意公开状态和任意 $S\subseteq C$，$\lvert R_S\rvert\le\lvert\operatorname{Common}(S)\rvert$。

**证明**：若 $u\in R_S$，则 $u\in U$，故 $u\notin S$；且 $S=\operatorname{own}(u)\subseteq N(u)$。所以 $R_S\subseteq\operatorname{Common}(S)$。∎

$\lvert\operatorname{Common}(S)\rvert$ 在平移和 $D_4$ 下不变，可按 47 类逐一计算（摆法表的 `common` 字段）：$k=1$ 时为 8；$k=2$ 的 5 类依次为 1、2、2、3、4；$k=3$ 的 9 类中 7 类为 1、2 类为 2；$k=4$ 的 13 类中 12 类为 1、1 类为 2；$k\ge5$ 时恒为 1。因此 $k\ge5$ 的集合区域至多 1 格，其雷数只能为 $0$ 或 $1$。

### 定理 4（模块关联矩阵的幺模主元）

本定理只考虑模块单独存在的情形，即模块 $S$ 的全部邻格都是未开格。

**命题**：设 $c\in\mathbb{Z}^2$，$S\subseteq N(c)$，$\lvert S\rvert=k\ge1$。对 $p\in S$ 令 $\pi(p)=2p-c$，称 $\pi(p)$ 所在的区域为 $p$ 的主元区域。则 $k$ 个主元区域两两不同，且关联矩阵 $A$ 中由这 $k$ 列构成的 $k\times k$ 子矩阵 $B$ 满足 $\det B=1$。

**证明**：$d(\pi(p),c)=2$，而 $S$ 中各格与 $c$ 的距离为 1，故 $\pi(p)\notin S$，是模块的未开格。$N(c)$ 中与 $\pi(p)$ 相邻的格为：$p$ 为角位（$p-c$ 的两个分量都非零）时只有 $p$；$p$ 为边位时为 $p$ 及与 $p$ 相邻的两个角位。因此角位 $p$ 的主元区域的拥有者集为 $\{p\}$；边位 $p$ 的主元区域的拥有者集含 $p$，不含其他边位，可能含相邻角位。由此 $k$ 个主元区域两两不同。将行与列都按「边位在前、角位在后」排序：边位行在本行对应的主元列上为 1，在其他边位主元列和全部角位主元列上为 0；角位行在角位主元列上构成单位阵，在边位主元列上可能为 1。故
$$B=\begin{pmatrix}I&0\\X&I\end{pmatrix},\qquad\det B=1.\ \blacksquare$$

记 $\mathcal{P}$ 为主元区域的集合，$\mathcal{F}$ 为其余区域（称为自由区域）的集合，$A_{\mathcal{F}}$ 为 $A$ 中自由区域对应的列，$e_f$ 为第 $f$ 个单位向量。

**推论 4.1**：$\operatorname{rank}A=k$。满足 $A\delta=0$ 的实向量构成 $r-k$ 维空间。

**推论 4.2（整数交换基）**：$B^{-1}=\begin{pmatrix}I&0\\-X&I\end{pmatrix}$ 是整数矩阵。对每个 $f\in\mathcal{F}$ 令 $v_f=e_f-B^{-1}A_f$（$B^{-1}A_f$ 填入主元坐标）。则任意满足 $A\delta=0$ 的 $\delta\in\mathbb{Z}^r$ 都可唯一写成 $\delta=\sum_{f\in\mathcal{F}}\delta_fv_f$；换言之 $\{v_f\}$ 是格 $\ker A\cap\mathbb{Z}^r$ 的一组基。

**证明**：$\delta'=\delta-\sum_f\delta_fv_f$ 在全部自由坐标上为 $0$ 且 $A\delta'=0$，故 $B\delta'_{\mathcal{P}}=0$，由 $B$ 可逆得 $\delta'=0$。各 $v_f$ 为整数向量，因为 $B^{-1}$ 与 $A$ 都是整数矩阵。∎

**推论 4.3（接口判据）**：给定数值向量 $n\in\mathbb{Z}^k$ 与自由区域雷数 $c_{\mathcal{F}}\in\mathbb{Z}^{\mathcal{F}}$，满足 $Ac=n$ 的主元区域雷数唯一，为
$$c_{\mathcal{P}}=B^{-1}\bigl(n-A_{\mathcal{F}}c_{\mathcal{F}}\bigr)\in\mathbb{Z}^k。$$
因此，模块在数值 $n$ 下存在可行布局，当且仅当存在 $c_{\mathcal{F}}$ 满足 $0\le c_f\le\lvert f\rvert$（$f\in\mathcal{F}$），使上式给出的每个 $c_R$（$R\in\mathcal{P}$）满足 $0\le c_R\le\lvert R\rvert$。

对 $N(0)$ 的全部 255 个非空子集逐一计算，每个 $v_f$ 的分量都属于 $\{-1,0,1\}$；推论 4.2 本身只保证分量为整数。摆法表的 `pivots` 与 `exchanges` 字段记录这组主元与交换基。

## 3 一般公开状态的结构性质

### 定理 5（单调性与嵌入）

**命题**：

1. 若 $X\subseteq Y\subseteq\overline{C}$，则 $X$ 钉死的格都被 $Y$ 钉死。
2. 设 $S\subseteq C$，$\mathcal{Q}_S$ 为按 $\operatorname{own}(u)\cap S$ 对 $\bigcup_{t\in S}N(t)\cap U$ 的划分。$S$ 在公开状态中钉死 $u$，当且仅当 $S$ 在以 $\mathcal{Q}_S$ 的各类为区域、以实际格数为容量的模块中钉死 $u$。特别地，若 $\bigcup_{t\in S}N(t)\setminus S\subseteq U$，后者就是模块 $S$ 单独存在时的分析。

**证明**：1. 满足 $Y$ 的布局都满足 $X$。2. 由定理 2，两者的条件都只依赖 $\mathcal{Q}_S$ 上的雷数，且可行集 $F_S$ 相同。∎

**模块取值的分类**：固定模块 $S$ 的数值 $n$，按模块单独存在时被 $S$ 钉死的格的多少，称该取值为

- **全钉死**：模块的全部格都被钉死；
- **部分钉死**：部分格被钉死；
- **全可接**：没有格被钉死。

由定理 5，若模块嵌入公开状态时 $\bigcup_{t\in S}N(t)\setminus S\subseteq U$，则模块中被钉死的格在公开状态中仍被钉死，且最少线索数不超过 $k$；其余格是否被钉死取决于模块外的线索。摆法表的 `scenarios` 字段统计各摆法三类取值的个数。

### 定理 6（同构不变性）

**命题**：设两个公开状态之间存在双射 $\psi:\overline{C}\to\overline{C}'$（$\psi(t_0)=t_0'$）与区域之间的双射 $\varphi$，满足 $\lvert\varphi(R)\rvert=\lvert R\rvert$，$t$ 拥有 $R$ 当且仅当 $\psi(t)$ 拥有 $\varphi(R)$，且 $n_{\psi(t)}=n_t$。则对任意 $X\subseteq\overline{C}$ 与任意 $u\in R$，$X$ 钉死 $u$ 当且仅当 $\psi(X)$ 钉死 $\varphi(R)$ 中的格。特别地，对应格的最少线索数相等。

**证明**：在每对 $R$、$\varphi(R)$ 之间任取格的双射，拼成 $\sigma:U\to U'$。$\sigma$ 保持每个格与每条线索的拥有关系，因此 $x$ 满足 $X$ 当且仅当 $x\circ\sigma^{-1}$ 满足 $\psi(X)$。由定理 2.3，钉死与否只取决于区域，与区域内选哪个格无关。∎

定理 6 只断言单个公开状态的结论。整局回放中，开格后揭开的数值取决于真实布局 $x^*$，不由当前状态的结构决定；因此峰值线索数、多线索推理回合数等整局指标，由结构与 $x^*$ 共同决定。

### 定理 7（分组与接口）

把 $C$ 划分为组 $G_1,\dots,G_m$。对区域 $R_S$：若 $S$ 与至少两个组相交，称其为共享区域；若 $\varnothing\ne S\subseteq G_j$，称其为组 $j$ 的内部区域；外部区域即 $S=\varnothing$ 的区域。记共享区域雷数向量为 $s$，外部区域的格数之和为 $O$。对给定 $s$，令 $P_j(s)$ 为组 $j$ 内部区域雷数向量 $c^{(j)}$ 的集合，满足 $0\le c^{(j)}_R\le\lvert R\rvert$ 且 $G_j$ 的全部条件在 $(s,c^{(j)})$ 下成立；令 $T_j(s)=\{\sum_Rc^{(j)}_R:\ c^{(j)}\in P_j(s)\}$。

**命题**：存在满足 $\overline{C}$ 的布局，当且仅当存在 $s$（$0\le s_R\le\lvert R\rvert$），使每个 $P_j(s)$ 非空，且
$$M-\sum_Rs_R\ \in\ T_1(s)+\dots+T_m(s)+\{0,1,\dots,O\}。$$

**证明**：$t\in G_j$ 的条件只涉及 $t$ 拥有的区域，它们是共享区域或组 $j$ 的内部区域。不同组的内部区域互不相交，所以在 $s$ 固定后，各组条件彼此独立；剩下的只有 $t_0$，它只依赖 $\sum s$、各组内部雷数之和与外部雷数。外部雷数可取 $0$ 到 $O$ 的任意整数。∎

**递归合并**：将 $G_i$ 与 $G_j$ 合并为一组时，原先只被二者共享的区域成为新组的内部区域，新组的可行集由两组可行集在公共共享区域上连接得到。若以组为节点、以共享区域为超边的交互超图是树，按叶子逐次合并即可在多项式规模内精确判定；有环时，环上的共享区域须联合枚举。

### 定理 8（必需线索）

设 $\overline{C}$ 钉死 $u$。令
$$W(u)=\{t\in\overline{C}:\ \overline{C}\setminus\{t\}\text{ 不钉死 }u\}。$$
等价地，$t\in W(u)$ 当且仅当存在满足 $\overline{C}\setminus\{t\}$ 且 $x_u\ne x^*_u$ 的布局，称为 $t$ 的单线索见证。

**命题**：每个钉死 $u$ 的 $X\subseteq\overline{C}$ 都满足 $W(u)\subseteq X$。因此 $\mu(u)\ge\lvert W(u)\rvert$；若 $W(u)$ 本身钉死 $u$，则 $W(u)$ 是唯一的最小钉死集，$\mu(u)=\lvert W(u)\rvert$。

**证明**：若 $t\in W(u)$ 而 $t\notin X$，则 $X\subseteq\overline{C}\setminus\{t\}$；由定理 5.1，$X$ 钉死 $u$ 推出 $\overline{C}\setminus\{t\}$ 钉死 $u$，与 $t\in W(u)$ 矛盾。若 $W(u)$ 钉死 $u$，任一钉死集都包含 $W(u)$，故 $W(u)$ 是唯一的最小者。∎

把 $\overline{C}$ 换成 $C$ 得到 $W_C(u)$，结论同样成立。引擎的 `minimumProof` 先逐条去掉线索检验能否翻转目标格，求出的必需线索即 $W(u)$；$W(u)$ 能钉死目标时直接返回，否则转入命中集搜索。

## 4 二部结构

### 4.1 定义

**二部结构**：公开状态的每个非外部区域都满足 $\lvert S\rvert\le2$，且以 $C$ 为节点、以每个二集合区域 $R_{\{p,q\}}$ 为边 $\{p,q\}$ 的图是二部图。取定一个二染色 $\sigma:C\to\{0,1\}$，记 $C_i=\sigma^{-1}(i)$。

**关于名称**：二部结构只含一集合与二集合区域。它的线索图可以是链、偶环，也可以是树或由多个偶环组成的网格状结构，因此「链式」或「环状」只描述了其中的特例。二部结构的关联矩阵是二部图的点边关联矩阵，属于组合优化中的网络矩阵，本文早期版本因此称其为「网络结构」；为免与一般意义的「网状」混淆，现统一称为二部结构。含三集合以上区域的结构见 §5.3。

**区域有向图** $D$：节点集为 $C\cup\{\infty^+,\infty^-\}$。每个区域 $R$ 对应一条有向边 $e_R$：

| 区域 | 边 $e_R$ |
|---|---|
| $R_{\{p,q\}}$，$p\in C_0$，$q\in C_1$ | $p\to q$ |
| $R_{\{p\}}$，$p\in C_0$ | $p\to\infty^-$ |
| $R_{\{p\}}$，$p\in C_1$ | $\infty^+\to p$ |
| 外部区域 $R_\varnothing$ | $\infty^+\to\infty^-$ |

于是每条边的尾在 $C_0\cup\{\infty^+\}$，头在 $C_1\cup\{\infty^-\}$。

**残量图** $D(c)$：对区域雷数向量 $c$，每个区域 $R$ 的边 $e_R=a\to b$ 在 $c_R<\lvert R\rvert$ 时贡献弧 $a\to b$（加雷），在 $c_R>0$ 时贡献弧 $b\to a$（减雷）。

**收缩**：对 $X\subseteq\overline{C}$，定义 $D_X(c)$ 为对 $D(c)$ 做如下节点收缩所得的图：

- 若 $t_0\notin X$，把 $(C\setminus X)\cup\{\infty^+,\infty^-\}$ 收缩为一个节点 $\varphi$；
- 若 $t_0\in X$，把 $(C_0\setminus X)\cup\{\infty^+\}$ 收缩为 $\varphi^+$，把 $(C_1\setminus X)\cup\{\infty^-\}$ 收缩为 $\varphi^-$。

节点 $v$ 在 $D_X$ 中的像记为 $\hat v$。

特别地，$D_{\overline{C}}=D$；$D_C$ 是把 $\infty^+$ 与 $\infty^-$ 合并为一个节点 $\infty$ 所得的图。

### 引理 A（条件即环流）

设公开状态为二部结构，$X\subseteq\overline{C}$，$c$ 满足 $0\le c_R\le\lvert R\rvert$。在 $D_X$ 中把每个区域 $R$ 看作一条边（两端均被收缩到同一节点时为自环）。则 $c$ 满足 $X$ 的条件，当且仅当 $\delta=c-c^*$ 是 $D_X$ 上的环流，即在 $D_X$ 的每个节点处流入量等于流出量。

**证明**：$D$ 中 $C_0\cup\{\infty^+\}$ 的节点只有出边，$C_1\cup\{\infty^-\}$ 的节点只有入边。对 $p\in C_0\cap X$，$p$ 的条件为其出边雷数之和等于 $n_p$；$c^*$ 满足它，所以它等价于 $\delta$ 在 $p$ 处的出流量为 $0$，即 $p$ 处守恒。$q\in C_1\cap X$ 同理。

若 $t_0\notin X$，只剩收缩节点 $\varphi$；全部节点的净流量之和恒为 $0$，其余节点都守恒，所以 $\varphi$ 自动守恒，且 $\varphi$ 不对应任何条件。

若 $t_0\in X$，在 $X\cap C$ 的条件成立时，
$$\sum_Rc_R=\sum_{p\in C_0\cap X}n_p+\sum_{e_R\text{ 的尾属于 }\varphi^+}c_R,$$
因为每条边的尾或在 $C_0\cap X$，或在 $\varphi^+=(C_0\setminus X)\cup\{\infty^+\}$。所以 $t_0$ 的条件等价于 $\delta$ 在 $\varphi^+$ 处的出流量为 $0$；$\varphi^+$ 中的节点都没有入边，这就是 $\varphi^+$ 处守恒。$\varphi^-$ 的守恒随之成立。∎

### 定理 9（二部结构下的钉死判据）

设 $u\in R$，$e_R=x\to y$。若 $c^*_R=\lvert R\rvert$（$u$ 为雷），令 $r=x$、$s=y$；若 $c^*_R=0$（$u$ 安全），令 $r=y$、$s=x$。此时 $s\to r$ 是 $R$ 在 $D(c^*)$ 中唯一的残量弧。

**命题**：$X\subseteq\overline{C}$ 钉死 $u$，当且仅当 $c^*_R\in\{0,\lvert R\rvert\}$，且在 $D_X(c^*)$ 中不存在从 $\hat r$ 到 $\hat s$ 的有向路径（$\hat r=\hat s$ 时视为存在长度为 $0$ 的路径）。

**证明**：若 $0<c^*_R<\lvert R\rvert$，由定理 2.3，$u$ 未被钉死。下设 $c^*_R\in\{0,\lvert R\rvert\}$；由定理 2.3，$X$ 钉死 $u$ 当且仅当不存在满足 $X$ 且 $c_R\ne c^*_R$ 的区域雷数向量 $c$。

（必要性）设存在路径 $\hat r\rightsquigarrow\hat s$。它与弧 $\hat s\to\hat r$ 组成 $D_X(c^*)$ 中的有向环 $\Gamma$。令 $\delta_R=+1$ 若 $\Gamma$ 经过 $R$ 的正向弧，$-1$ 若经过反向弧，其余为 $0$。$\delta$ 是 $D_X$ 上的环流；残量弧的定义保证 $0\le c^*+\delta\le\lvert R\rvert$。由引理 A，$c^*+\delta$ 满足 $X$，且 $\delta_R\ne0$。

（充分性）设 $c$ 满足 $X$ 且 $c_R\ne c^*_R$。由引理 A，$\delta=c-c^*$ 是环流。把 $\delta_e>0$ 的边视为正向弧、流量 $\delta_e$，$\delta_e<0$ 的边视为反向弧、流量 $-\delta_e$；由 $0\le c\le\lvert R\rvert$，这些弧都是 $D_X(c^*)$ 的残量弧。非负环流可分解为若干有向环之和，其中必有一个经过 $R$ 的弧 $s\to r$ 的像，从而给出 $\hat r\rightsquigarrow\hat s$。∎

取 $X=\overline{C}$ 得：$u$ 被全部公开条件钉死，当且仅当 $c^*_R\in\{0,\lvert R\rvert\}$ 且在 $D(c^*)$ 中 $r$ 不可达 $s$。取 $X=C$ 得：$u$ 被全部线索钉死，当且仅当同样的条件在 $D_C(c^*)$ 中成立。

### 定理 10（不计总雷数的最少线索数）

设 $C$ 钉死 $u$，记号同定理 9。在 $D_C(c^*)$ 中令 $\mathcal{A}$ 为从 $r$ 可达的节点集，$\mathcal{B}$ 为可达 $s$ 的节点集（均含起点自身）。

**命题**：对 $X\subseteq C$，$X$ 钉死 $u$ 当且仅当「$\infty\notin\mathcal{A}$ 且 $\mathcal{A}\subseteq X$」或「$\infty\notin\mathcal{B}$ 且 $\mathcal{B}\subseteq X$」。因此 $\mathcal{A}$、$\mathcal{B}$ 中不含 $\infty$ 者恰为全部极小钉死集，且
$$\mu_C(u)=\min\bigl\{\lvert\mathcal{A}\rvert:\infty\notin\mathcal{A}\bigr\}\cup\bigl\{\lvert\mathcal{B}\rvert:\infty\notin\mathcal{B}\bigr\}。$$

**证明**：令 $F=(C\setminus X)\cup\{\infty\}$，$D_X$ 由 $D_C$ 把 $F$ 收缩为一点得到。由定理 9，$C$ 钉死 $u$ 意味着 $D_C(c^*)$ 中 $r$ 不可达 $s$，故 $\mathcal{A}\cap\mathcal{B}=\varnothing$。$D_X(c^*)$ 中的路径 $\hat r\rightsquigarrow\hat s$ 若不经过收缩点，则它就是 $D_C(c^*)$ 中的路径，不存在；若经过，截取首次进入与末次离开收缩点的两段，即得 $\mathcal{A}\cap F\ne\varnothing$ 且 $\mathcal{B}\cap F\ne\varnothing$；反之亦然。再由定理 9，$X$ 钉死 $u$ 当且仅当 $\mathcal{A}\cap F=\varnothing$ 或 $\mathcal{B}\cap F=\varnothing$。因 $\infty\in F$，这即命题中的两个条件。$\mathcal{A}$ 与 $\mathcal{B}$ 不交，故二者互不包含，各自是极小的。∎

求 $\mathcal{A}$ 与 $\mathcal{B}$ 只需两次图搜索，时间与区域数成线性。实现为 `scripts/junction-flow.cjs` 的 `minimumClues`。

### 定理 11（交替加减形式）

令 $\varepsilon_t=+1$（$t\in C_0$）或 $-1$（$t\in C_1$）。对 $Z\subseteq C$ 记 $L_Z(c)=\sum_{t\in Z}\varepsilon_t\sum_{R\subseteq N(t)}c_R$。

**命题**：在定理 10 的条件下，若 $\infty\notin\mathcal{A}$，则 $\sum_{t\in\mathcal{A}}\varepsilon_tn_t=\max\{L_{\mathcal{A}}(c):0\le c\le\lvert R\rvert\}$；若 $\infty\notin\mathcal{B}$，则 $\sum_{t\in\mathcal{B}}\varepsilon_tn_t=\min\{L_{\mathcal{B}}(c):0\le c\le\lvert R\rvert\}$。两种情形下，取到极值都迫使 $c_R=c^*_R$。

**证明**：在 $L_Z(c)$ 中，两端都在 $Z$ 内的边系数为 $(+1)+(-1)=0$；尾在 $Z$、头在 $Z$ 外的边系数为 $+1$；头在 $Z$、尾在 $Z$ 外的边系数为 $-1$；其余为 $0$。故 $L_Z(c)\le\sum_{\text{尾在 }Z\text{、头在外}}\lvert R\rvert$，等号当且仅当这些边全满、头在 $Z$ 的跨界边全空。

$\mathcal{A}$ 对残量弧封闭。尾在 $\mathcal{A}$、头在外的边若未满，会有一条离开 $\mathcal{A}$ 的正向弧，矛盾，故全满；头在 $\mathcal{A}$、尾在外的边若非空，会有一条离开 $\mathcal{A}$ 的反向弧，故全空。于是 $L_{\mathcal{A}}(c^*)=\sum_{t\in\mathcal{A}}\varepsilon_tn_t$ 达到上界。任何满足 $\mathcal{A}$ 的 $c$ 都有 $L_{\mathcal{A}}(c)=\sum_{t\in\mathcal{A}}\varepsilon_tn_t$，因而也取到上界，所有跨界边都被钉死。$u$ 的区域 $R$ 两端分别为 $r\in\mathcal{A}$、$s\notin\mathcal{A}$，是一条跨界边。$\mathcal{B}$ 对残量弧的反向封闭，同理得下界。∎

因此，二部结构中每个被 $C$ 钉死的格，都有一个最小钉死集，使其推导是该集合内线索的 $\pm1$ 加减。逆否地，若某个被钉死的格的每个最小推导都不是 $\pm1$ 加减，则该公开状态不是二部结构。

### 4.2 计入总雷数

### 定理 12（闭集刻画）

本定理及定理 13、14 中，$U$ 取全部未开格，外部区域按 §4.1 对应边 $\infty^+\to\infty^-$。设 $\overline{C}$ 钉死 $u$，记号同定理 9。称 $D$ 的节点子集 $Z$ 为闭集，若 $D(c^*)$ 中不存在从 $Z$ 内指向 $Z$ 外的残量弧。

**命题**：$X\subseteq\overline{C}$ 钉死 $u$，当且仅当存在闭集 $Z$，满足 $r\in Z$、$s\notin Z$，且 $D_X$ 的每个收缩类要么整体含于 $Z$，要么与 $Z$ 不交。

**证明**：（必要性）设 $X$ 钉死 $u$。令 $\hat Z$ 为 $D_X(c^*)$ 中从 $\hat r$ 可达的节点集，$Z$ 为 $\hat Z$ 的原像。$Z$ 由若干收缩类整体组成；若有残量弧 $a\to b$ 满足 $a\in Z$，则 $\hat a\to\hat b$ 是 $D_X(c^*)$ 的弧或自环，故 $\hat b\in\hat Z$、$b\in Z$，所以 $Z$ 闭；由定理 9，$\hat s\notin\hat Z$，故 $s\notin Z$。（充分性）$Z$ 由收缩类整体组成且闭，故其像 $\hat Z$ 在 $D_X(c^*)$ 中闭，含 $\hat r$ 而不含 $\hat s$，从而 $\hat r$ 不可达 $\hat s$；由定理 9，$X$ 钉死 $u$。∎

### 定理 13（计入总雷数的最少线索数）

对闭集 $Z$ 和 $a,b\in\{0,1\}$，若 $[\infty^+\in Z]=a$ 且 $[\infty^-\in Z]=b$，令
$$\kappa_{a,b}(Z)=\bigl\lvert\{p\in C_0:[p\in Z]\ne a\}\bigr\rvert+\bigl\lvert\{q\in C_1:[q\in Z]\ne b\}\bigr\rvert，$$
否则令 $\kappa_{a,b}(Z)=+\infty$。

**命题**：
$$\mu(u)=\min_{a,b\in\{0,1\}}\Bigl(\min_{Z\text{ 闭},\,r\in Z,\,s\notin Z}\kappa_{a,b}(Z)+[a\ne b]\Bigr)。$$

**证明**：固定满足 $r\in Z$、$s\notin Z$ 的闭集 $Z$，取 $a=[\infty^+\in Z]$、$b=[\infty^-\in Z]$。

（$\le$）令 $X\cap C$ 为 $\kappa_{a,b}(Z)$ 中计数的线索；当 $a\ne b$ 时令 $t_0\in X$，否则 $t_0\notin X$。$a=b$ 时唯一的收缩类为 $(C\setminus X)\cup\{\infty^\pm\}$，其中每个节点在 $Z$ 中的归属都等于 $a$；$a\ne b$ 时两个收缩类分别由归属为 $a$ 的 $(C_0\setminus X)\cup\{\infty^+\}$ 和归属为 $b$ 的 $(C_1\setminus X)\cup\{\infty^-\}$ 组成。由定理 12，$X$ 钉死 $u$，且 $\lvert X\rvert=\kappa_{a,b}(Z)+[a\ne b]$。

（$\ge$）设 $X$ 钉死 $u$，取定理 12 给出的 $Z$。若 $t_0\notin X$，唯一收缩类整体在或不在 $Z$ 中，故 $a=b$，且不在 $X$ 中的线索归属都等于 $a$，于是 $\lvert X\rvert\ge\kappa_{a,a}(Z)$。若 $t_0\in X$，类 $(C_0\setminus X)\cup\{\infty^+\}$ 的归属为 $a$，类 $(C_1\setminus X)\cup\{\infty^-\}$ 的归属为 $b$，于是 $\lvert X\rvert\ge\kappa_{a,b}(Z)+1\ge\kappa_{a,b}(Z)+[a\ne b]$。∎

对每组 $(a,b)$，内层最小化是带权最小闭集问题：节点的代价只取决于它是否属于 $Z$，约束为对残量弧封闭及 $r,s,\infty^\pm$ 的归属固定。由 Picard 的归约，它等价于一个最小 $s$–$t$ 割，可在多项式时间内求解。实现为 `scripts/junction-flow.cjs` 的 `minimumCluesWithTotal`。

**推论 13.1（计入总雷数时仍为交替加减）**：令 $T=C_0\cup\{\infty^+\}$，$H=C_1\cup\{\infty^-\}$；$D$ 的每条边从 $T$ 指向 $H$。对 $v\in T$ 记 $\operatorname{out}_v(c)$ 为以 $v$ 为尾的边的雷数之和，对 $v\in H$ 记 $\operatorname{in}_v(c)$ 为以 $v$ 为头的边的雷数之和。对闭集 $Z$ 定义
$$L_Z(c)=\sum_{v\in Z\cap T}\operatorname{out}_v(c)-\sum_{v\in Z\cap H}\operatorname{in}_v(c)。$$
则 $L_Z(c^*)=\max\{L_Z(c):0\le c\le\lvert R\rvert\}$，且取到最大值迫使 $c_R=c^*_R$（证明同定理 11：两端都在 $Z$ 内的边系数为 $0$，跨界边由 $Z$ 的闭性处于边界）。在满足全部条件的 $c$ 上，$\operatorname{out}_p=n_p$（$p\in C_0$），$\operatorname{in}_q=n_q$（$q\in C_1$），且
$$\operatorname{out}_{\infty^+}=M-\sum_{p\in C_0}n_p,\qquad\operatorname{in}_{\infty^-}=M-\sum_{q\in C_1}n_q。$$
代入后，$L_Z$ 化为以 $\pm1$ 为系数的线索数值之和：$a=1$ 时，$C_0$ 中属于 $Z$ 的线索的项与 $\infty^+$ 项中的对应项抵消，剩下 $C_0\setminus Z$ 中的线索；$a=0$ 时剩下 $C_0\cap Z$ 中的线索。$C_1$ 一侧按 $b$ 同理。$M$ 的系数为 $a-b$。所以 $L_Z$ 恰好只涉及定理 13 中 $(a,b)$ 对应的钉死集 $X$，$t_0$ 出现当且仅当 $a\ne b$。即：计入总雷数后，二部结构下每个被钉死的格仍有一个最小推导是 $\pm1$ 加减。

### 定理 14（外部区域不在边界时总雷数无用）

**命题**：设存在外部区域 $R_\varnothing$，且 $0<c^*_{R_\varnothing}<\lvert R_\varnothing\rvert$。则对每个被 $\overline{C}$ 钉死的格 $u$，$u$ 也被 $C$ 钉死，且 $\mu(u)=\mu_C(u)$。

**证明**：$R_\varnothing$ 既非空也非满，故 $D(c^*)$ 中同时有弧 $\infty^+\to\infty^-$ 与 $\infty^-\to\infty^+$。于是每个闭集都满足 $[\infty^+\in Z]=[\infty^-\in Z]$，定理 13 中只有 $a=b$ 的项有限，对应的钉死集都不含 $t_0$。所以存在 $X\subseteq C$ 钉死 $u$，且 $\lvert X\rvert=\mu(u)$；由此 $\mu_C(u)\le\mu(u)$，又 $\mu(u)\le\mu_C(u)$ 恒成立。∎

由定理 14，总雷数只有在外部区域为空或为满（包括不存在外部区域）时，才可能降低二部结构中的最少线索数。

`test/junction-theory/` 在 400 个 $5\times4$ 随机二部结构棋盘上，把定理 12～14 的结论与逐格穷举对比：共 2434 个被 $\overline{C}$ 钉死的格，其中 448 个格的最少线索数只有借助总雷数才能取到；所有格的钉死结论与 $\mu(u)$ 都与穷举一致，外部区域不在边界的格都满足 $\mu(u)=\mu_C(u)$。研究阶段另在 5500 个棋盘、30546 个钉死格上检验，未发现反例。

## 5 含三集合以上区域的零件

### 5.1 封闭零件

### 定理 15（封闭零件）

设 $S\subseteq C$，$\lvert S\rvert=k$，$\mathcal{Q}_S$ 如定理 5.2。称 $Q\in\mathcal{Q}_S$ 为私有类，若其中每个格 $u$ 都满足 $\operatorname{own}(u)\subseteq S$。设 $Q_0\in\mathcal{Q}_S$ 被 $S$ 钉死。称 $(S,Q_0)$ 为**封闭零件**，若对每条 $t\in S$，存在雷数向量 $c'\in\mathbb{Z}^{\mathcal{Q}_S}$，满足

1. $0\le c'_Q\le\lvert Q\rvert$，且 $c'$ 满足 $S\setminus\{t\}$ 的条件；
2. $c'_{Q_0}\ne c^*_{Q_0}$；
3. 对每个非私有类 $Q$，$c'_Q=c^*_Q$。

称 $c'$ 为 $t$ 的局部见证。若还满足 $\sum_Qc'_Q=\sum_Qc^*_Q$，称其保持总数。

**命题**：若 $(S,Q_0)$ 为封闭零件，则对每个 $u\in Q_0$，$S$ 是 $u$ 在 $C$ 中唯一的最小钉死集，$\mu_C(u)=k$。若每条 $t\in S$ 都有保持总数的局部见证，则 $S$ 也是 $u$ 在 $\overline{C}$ 中唯一的最小钉死集，$\mu(u)=k$。

**证明**：对 $t\in S$ 及其局部见证 $c'$，构造布局 $x$：在非私有类和 $\mathcal{Q}_S$ 之外的格上取 $x=x^*$；在每个私有类 $Q$ 中任选 $c'_Q$ 个格为雷，且当 $Q=Q_0$ 时按 $c'_{Q_0}$ 的取值让 $x_u\ne x^*_u$（由条件 2 及定理 2.3 的证明，这总可做到）。对 $t'\in C\setminus S$，$N(t')\cap U$ 不含私有类的格，故 $x$ 在其上与 $x^*$ 相同，$t'$ 的条件成立。由定理 2.1，$S\setminus\{t\}$ 的条件由 $c'$ 保证。所以 $x$ 满足 $C\setminus\{t\}$ 且翻转 $u$，$t\in W_C(u)$。于是 $S\subseteq W_C(u)$；又 $S$ 钉死 $u$，由定理 8，$S$ 是唯一的最小钉死集。见证保持总数时，$x$ 还满足 $t_0$ 的条件，同样的论证给出 $S\subseteq W(u)$。∎

**零件的离线枚举**：模块 $S$ 单独存在时，全部类都是私有类，条件 3 自动成立。`scripts/junction-parts.cjs` 对每种摆法枚举全部区域雷数向量，列出满足条件 1、2 的 $(n,R)$，即单独存在时的封闭零件，结果写入摆法表的 `parts` 字段。嵌入棋盘时，只需检查条件 3：见证改动的区域不被 $S$ 外的线索覆盖。`test/junction-theory/` 把零件放在 $7\times7$ 棋盘中央，随机布置其余雷位与 0～2 条外部线索，取满足条件 3 的 120 例，逐格穷举验证 $\mu_C(u)=k$。

### 5.2 全幺模零件

### 定理 16（全幺模零件的推导是整数加权和）

**命题**：设模块 $S$ 单独存在，关联矩阵 $A$ 全幺模，区域 $R$ 在数值 $n$ 下被钉死为 $b$。则存在整数向量 $y\in\mathbb{Z}^k$ 与 $z,z'\in\mathbb{Z}_{\ge0}^r$，使对每个满足 $Ac=n$、$0\le c\le\lvert\cdot\rvert$ 的实向量 $c$，
$$c_R\le y^{\mathsf T}Ac+z^{\mathsf T}c\le y^{\mathsf T}n+z^{\mathsf T}\lvert\cdot\rvert=b$$
（当 $b=0$ 时）；当 $b=\lvert R\rvert$ 时有对称的下界链，由 $z'$ 给出。这里 $\lvert\cdot\rvert$ 表示各区域格数组成的向量。

**证明**：以 $b=0$ 为例。约束矩阵 $\begin{pmatrix}A\\-A\\I\\-I\end{pmatrix}$ 全幺模，右端为整数，由 Hoffman–Kruskal 定理，多面体 $P=\{c:Ac=n,\ 0\le c\le\lvert\cdot\rvert\}$ 的每个非空面都含整数点。若 $\max_{c\in P}c_R>0$，最优面含整数点 $c$，其 $c_R\ge1$ 且对应可行布局，与钉死矛盾；故线性规划最大值为 $0$。其对偶为
$$\min\ y^{\mathsf T}n+z^{\mathsf T}\lvert\cdot\rvert\quad\text{s.t.}\quad A^{\mathsf T}y+z\ge e_R,\ z\ge0,$$
最优值为 $0$。约束矩阵 $\begin{pmatrix}A^{\mathsf T}&I\\0&I\end{pmatrix}$ 全幺模，右端为整数，故最优面含整数点 $(y,z)$。对 $c\in P$，由 $c\ge0$ 与 $A^{\mathsf T}y+z\ge e_R$ 得 $c_R\le(A^{\mathsf T}y+z)^{\mathsf T}c=y^{\mathsf T}n+z^{\mathsf T}c\le y^{\mathsf T}n+z^{\mathsf T}\lvert\cdot\rvert=0$。$b=\lvert R\rvert$ 时对 $\min c_R$ 作同样论证。∎

**$\pm1$ 推导的定义**：称零件 $(n,R)$ 有 $\pm1$ 推导，若存在 $\varepsilon\in\{-1,1\}^S$，令 $L_\varepsilon(c)=\sum_{t\in S}\varepsilon_t(Ac)_t$，满足 $\sum_t\varepsilon_tn_t=\max\{L_\varepsilon(c):0\le c\le\lvert\cdot\rvert\}$，且 $L_\varepsilon$ 中 $c_R$ 的系数在 $R$ 为雷时为正、为安全时为负。这样取到最大值迫使 $c_R$ 取边界值。否则称该零件需要复杂推导。

**对 47 种摆法的精确计算**（模块单独存在，所有数值组合）：

| $k$ | 摆法数 | 全幺模 | 含需要复杂推导的零件 | 其中目标为 $k$ 集合区域 |
|---|---:|---:|---:|---:|
| 1 | 1 | 1 | 0 | 0 |
| 2 | 5 | 5 | 0 | 0 |
| 3 | 9 | 6 | 3 | 0 |
| 4 | 13 | 9 | 4 | 4 |
| 5 | 10 | 3 | 6 | 0 |
| 6 | 6 | 1 | 5 | 5 |
| 7 | 2 | 0 | 2 | 1 |
| 8 | 1 | 0 | 1 | 1 |

由此表可读出：

1. 25 种全幺模摆法的全部零件都有 $\pm1$ 推导。定理 16 只保证整数权；系数可取 $\pm1$ 由定理 18 一般地证明。
2. 需要复杂推导的零件只出现在非全幺模摆法中，与定理 16 相容。22 种非全幺模摆法中，只有 $(0,0)(0,1)(2,1)(0,2)(2,2)$ 的全部零件都有 $\pm1$ 推导。
3. 摆法 $(0,0)(0,1)(2,1)(2,2)$ 没有封闭零件：它在任何数值下都不存在需要全部 4 条线索的格。
4. 目标为 $k$ 集合区域且需要复杂推导的零件，只出现在 11 种摆法中：$k=4$ 四种、$k=6$ 五种、$k=7$ 与 $k=8$ 各一种。
5. 旧生成器使用的两种多集合摆法 $(0,0)(0,2)(2,2)$ 与 $(0,0)(2,0)(0,2)(2,2)$ 都是全幺模的。

### 5.3 全幺模结构

**定义**：对 $X\subseteq\overline{C}$，记 $A_X$ 为以 $X$ 中条件为行、以定理 2 中按 $\operatorname{own}(u)\cap X$ 划分的类为列的 0/1 矩阵（$t_0$ 的行全为 $1$）。若 $A_X$ 全幺模，称 $X$ 在该公开状态中构成**全幺模结构**。若某个区域满足 $\lvert S\rvert\ge3$ 或线索图含奇环，则 $A_C$ 不是二部图的关联矩阵，但仍可能全幺模，例如旧生成器使用的宽直角三集合 $(0,0)(0,2)(2,2)$（§5 表后第 5 条）。因此结构按包含关系分为三层：
$$\text{二部结构}\ \subsetneq\ \text{全幺模结构}\ \subsetneq\ \text{一般结构}。$$

### 定理 17（全幺模结构的钉死判据）

**命题**：设 $A_X$ 全幺模，$u\in Q$，$Q$ 为 $A_X$ 的一列，$c^*_Q\in\{0,\lvert Q\rvert\}$。令 $\omega=+1$（若 $c^*_Q=0$）或 $-1$（若 $c^*_Q=\lvert Q\rvert$）。则 $X$ 钉死 $u$，当且仅当不存在 $g\in\{-1,0,1\}^{\mathcal{Q}}$ 满足
$$A_Xg=0,\qquad 0\le c^*+g\le\lvert\cdot\rvert,\qquad g_Q=\omega。$$

**证明**：（必要性）若这样的 $g$ 存在，$c^*+g$ 满足 $X$ 的条件且 $c_Q\ne c^*_Q$，由定理 2.3，$X$ 不钉死 $u$。（充分性）若 $X$ 不钉死 $u$，由定理 2.3 存在满足 $X$ 的整数向量 $c$ 使 $c_Q\ne c^*_Q$；因 $c^*_Q$ 在边界，$\omega(c_Q-c^*_Q)\ge1$。令 $\delta=c-c^*$，则 $A_X\delta=0$。由引理 B(ii)，$\delta=\sum_i\lambda_ig_i$，$\lambda_i>0$，每个 $g_i$ 都是与 $\delta$ 同号的初等向量；由引理 B(i)，可把每个 $g_i$ 缩放为 $\{0,\pm1\}$ 向量。$\omega\delta_Q>0$，故某个 $g_i$ 满足 $g_{i,Q}=\omega$。对每个 $j$，若 $g_{i,j}\ne0$，则 $g_{i,j}$ 与整数 $\delta_j\ne0$ 同号，$\lvert\delta_j\rvert\ge1=\lvert g_{i,j}\rvert$，故 $c^*_j+g_{i,j}$ 介于 $c^*_j$ 与 $c_j$ 之间，满足容量约束。取 $g=g_i$ 即可。∎

**含义**：在全幺模结构中，判断一组线索能否钉死一个格，只需在 $\{-1,0,1\}$ 向量中搜索一次「容量内、不改变 $X$ 中任何数值、翻转目标」的调整，不必枚举雷数取值。这是定理 9 的推广：二部结构中这样的 $g$ 恰为残量图中的有向环。

`test/junction-theory/` 在 300 个 $A_C$ 全幺模的 $5\times5$ 随机棋盘（含多集合区域者逾 200 个）上，对全部线索和随机线索子集，逐区域比较定理 17 的判据与逐格穷举，结果一致。

### 5.4 推导证书与 $\pm1$ 定理

**定义（证书）**：设 $X\subseteq\overline{C}$，$Q$ 为区域，$c^*_Q\in\{0,\lvert Q\rvert\}$。称 $\varepsilon\in\mathbb{R}^X$ 为 $Q$ 的证书，若 $w=A_X^{\mathsf T}\varepsilon$ 满足：

- $w_j>0$ 时 $c^*_j=\lvert R_j\rvert$，$w_j<0$ 时 $c^*_j=0$（对每个区域 $j$）；
- $w_Q\ne0$。

$\varepsilon$ 的支撑 $\operatorname{supp}\varepsilon=\{t:\varepsilon_t\ne0\}$。$\varepsilon\in\{-1,0,1\}^X$ 时，证书就是把支撑中的线索按 $\pm1$ 加减的推导：$\sum_t\varepsilon_tn_t$ 等于 $w^{\mathsf T}c$ 在容量盒上的最大值，取到最大值即钉死 $w\ne0$ 的区域。§5 中「$\pm1$ 推导」即支撑为全部 $S$ 的 $\{\pm1\}$ 证书，定理 11 与推论 13.1 的推导也是证书。

### 引理 C（证书的支撑钉死目标）

**命题**：若 $\varepsilon$ 是 $Q$ 的证书，则 $\operatorname{supp}\varepsilon$ 钉死 $Q$ 以及每个 $w_j\ne0$ 的区域。本引理不要求全幺模。

**证明**：记 $Y=\operatorname{supp}\varepsilon$。对任意满足 $Y$ 的实向量 $c$（$0\le c\le\lvert\cdot\rvert$），$w^{\mathsf T}c=\varepsilon^{\mathsf T}A_Yc=\varepsilon^{\mathsf T}n_Y=w^{\mathsf T}c^*$。由证书的符号条件，$w^{\mathsf T}c^*=\sum_{w_j>0}w_j\lvert R_j\rvert$，这正是 $w^{\mathsf T}c$ 在容量盒上的最大值，取到它当且仅当 $w_j>0$ 的区域全满、$w_j<0$ 的区域全空。所以每个 $w_j\ne0$ 的区域在满足 $Y$ 的布局上都取边界值 $c^*_j$。∎

### 定理 18（全幺模结构中极小钉死集都有 $\pm1$ 证书）

**命题**：设 $X\subseteq\overline{C}$ 钉死 $Q$，且 $X$ 的任何真子集都不钉死 $Q$；设 $A_X$ 全幺模。则存在 $Q$ 的证书 $\varepsilon\in\{-1,0,1\}^X$，且 $\operatorname{supp}\varepsilon=X$。

**证明**：以 $c^*_Q=0$ 为例，$c^*_Q=\lvert Q\rvert$ 时把下文的 $e_Q$ 换成 $-e_Q$。

(a) $A_X$ 的行线性无关。否则某行 $(A_X)_t=\sum_{s\ne t}\lambda_s(A_X)_s$；由于 $c^*$ 满足全部条件，$n_t=\sum_s\lambda_sn_s$，于是满足 $X\setminus\{t\}$ 的 $c$ 都满足 $t$，$X\setminus\{t\}$ 也钉死 $Q$，与极小性矛盾。

(b) 存在实证书。令 $P=\{c:A_Xc=n_X,\ 0\le c\le\lvert\cdot\rvert\}$。由事实 1、2，$P$ 的顶点都是整数点，因而都是可行的区域雷数，在其上 $c_Q=0$；$P$ 有界，是其顶点的凸包，故 $c_Q$ 在 $P$ 上恒为 $0$。令 $L=\{j:c^*_j=0\}$，$H=\{j:c^*_j=\lvert R_j\rvert\}$，$T=\{d:A_Xd=0,\ d_L\ge0,\ d_H\le0\}$。对 $d\in T$，充分小的 $\lambda>0$ 使 $c^*+\lambda d\in P$，所以 $d_Q=0$，即 $e_Q^{\mathsf T}d\le0$ 在 $T$ 上恒成立。由 Farkas 引理，存在 $y\in\mathbb{R}^X$ 与 $\lambda_L,\lambda_H\ge0$，使 $e_Q=A_X^{\mathsf T}y-\sum_{j\in L}\lambda_je_j+\sum_{j\in H}\lambda_je_j$。令 $\varepsilon=-y$，$w=A_X^{\mathsf T}\varepsilon=-e_Q-\sum_L\lambda_je_j+\sum_H\lambda_je_j$：$w$ 在 $L$ 上 $\le0$，在 $H$ 上 $\ge0$，在其余区域上为 $0$，且 $w_Q\le-1$。所以 $\varepsilon$ 是证书。

(c) 取 $\{0,\pm1\}$ 证书。令 $K=\{\varepsilon:\ w=A_X^{\mathsf T}\varepsilon\text{ 满足 }w_L\le0,\ w_H\ge0,\ w_j=0\ (j\notin L\cup H)\}$，写成 $K=\{\varepsilon:M\varepsilon\le0\}$，$M$ 的各行是 $A_X^{\mathsf T}$ 的行或其相反数；由事实 1，$M$ 全幺模。$M\varepsilon=0$ 推出 $A_X^{\mathsf T}\varepsilon=0$，由 (a) 得 $\varepsilon=0$，故 $K$ 是尖锥，等于其极射线的锥包。(b) 中的证书属于 $K$ 且 $w_Q<0$，而 $K$ 上 $w_Q\le0$，所以某条极射线 $\rho$ 满足 $w_Q(\rho)<0$。设 $\lvert X\rvert=m$；$\rho$ 位于 $M$ 的某个秩为 $m-1$ 的 $(m-1)\times m$ 子矩阵 $M'$ 的核中，按引理 B(i) 证明中的构造，该核由 $\{0,\pm1\}$ 向量 $h\ne0$ 张成，故 $\rho$ 是 $h$ 的正数倍，可取 $\rho\in\{0,\pm1\}^X$。$\rho\in K$ 且 $w_Q(\rho)\ne0$，故 $\rho$ 是证书。由引理 C，$\operatorname{supp}\rho$ 钉死 $Q$；由极小性，$\operatorname{supp}\rho=X$。∎

### 定理 19（全幺模结构的最少线索数）

**命题**：若 $A_{\overline{C}}$ 全幺模，则对被 $\overline{C}$ 钉死的 $u\in Q$，
$$\mu(u)=\min\{\lvert\operatorname{supp}\varepsilon\rvert:\ \varepsilon\in\{-1,0,1\}^{\overline{C}}\text{ 是 }Q\text{ 的证书}\}。$$
把 $\overline{C}$ 换成 $C$，对 $\mu_C(u)$ 同样成立。

**证明**：由引理 C，每个证书的支撑都钉死 $u$，故右边 $\ge\mu(u)$。取一个大小为 $\mu(u)$ 的钉死集 $X$，它是极小的；$A_X$ 是 $A_{\overline{C}}$ 的行子矩阵，由事实 1 全幺模；由定理 18 存在支撑恰为 $X$ 的 $\{0,\pm1\}$ 证书，故右边 $\le\mu(u)$。∎

**推论 19.1**：在全幺模结构中，每个被钉死的格都有一个最少线索的推导是 $\pm1$ 加减；三集合以上区域本身不会带来复杂推导。复杂推导只能出现在非全幺模结构中。由此，§5 表后第 1 条对 25 种全幺模摆法的计算结论，以及定理 11、推论 13.1，都是定理 18 的特例（二部结构计入总雷数的情形由推论 13.1 直接证明，不依赖 $A_{\overline{C}}$ 是否全幺模）。

全幺模条件不能去掉。`test/junction-theory/` 在 300 个 $A_C$ 全幺模的 $5\times5$ 随机棋盘上枚举全部 $\{0,\pm1\}$ 权，确认每个证书的支撑都钉死目标（引理 C）、1200 个钉死格的 $\mu_C(u)$ 都等于证书的最小支撑（定理 19）、每个极小钉死集都有支撑恰为它的证书（定理 18）；在 200 个非全幺模棋盘上找到 37 个没有 $\{0,\pm1\}$ 证书的极小钉死集。

### 5.5 总雷数的补偿

### 定理 20（外部区域补偿见证的雷数差）

设外部区域 $E=R_\varnothing$ 非空，$c^*_E$ 为其真实雷数。设 $u\notin E$ 被 $\overline{C}$ 钉死，$t\in C$。

**命题**：若存在 $U\setminus E$ 上的取值 $x'$，满足 $C\setminus\{t\}$ 的全部条件，$x'_u\ne x^*_u$，且其雷数差
$$\Delta=\sum_{v\in U\setminus E}x'_v-\sum_{v\in U\setminus E}x^*_v$$
满足 $c^*_E-\lvert E\rvert\le\Delta\le c^*_E$，则 $t\in W(u)$。

**证明**：在 $E$ 中任选 $c^*_E-\Delta$ 个格为雷，与 $x'$ 拼成布局 $x$。$E$ 中的格不与任何线索相邻，所以 $C\setminus\{t\}$ 的条件不受影响；总雷数为 $\sum_{U\setminus E}x^*+\Delta+c^*_E-\Delta=M$。$x$ 满足 $\overline{C}\setminus\{t\}$ 且翻转 $u$，故 $t\in W(u)$。∎

**推论 20.1（多个零件的总雷数条件）**：$W(u)$ 按线索逐条定义，不同线索的见证彼此独立，不需要同时成立。所以嵌入多个封闭零件时，只需对每个零件的每条线索分别检查定理 20 的条件。若每个局部见证的雷数差都满足 $\lvert\Delta\rvert\le D$，而外部区域满足 $D\le c^*_E\le\lvert E\rvert-D$，则每个零件计入总雷数后的最少线索数仍恰为 $k$。局部见证只改动零件的私有格，故可取 $D$ 为零件私有格数的最大值。结合定理 14，此时总雷数既不减少也不增加零件的最少线索数。

`test/junction-theory/` 在随机小盘上取 411 例满足定理 20 条件的 $(u,t)$，其中 188 例 $\Delta\ne0$，逐格穷举确认 $t$ 计入总雷数后仍是必需线索。

### 5.6 证书规划与最少线索数算法

**证书规划**：对 $X\subseteq\overline{C}$ 与边界区域 $Q$，令 $\sigma_Q=-1$（$c^*_Q=0$）或 $+1$（$c^*_Q=\lvert Q\rvert$）。线性规划 $\mathrm{LP}_X(Q)$ 的变量为 $\varepsilon^+,\varepsilon^-\in\mathbb{R}^X_{\ge0}$，记 $\varepsilon=\varepsilon^+-\varepsilon^-$，$w=A_X^{\mathsf T}\varepsilon$：
$$\begin{aligned}
\min\ &\textstyle\sum_{t\in X}(\varepsilon^+_t+\varepsilon^-_t)\\
\text{s.t.}\ &w_j\le0\ \ (c^*_j=0,\ j\ne Q),\qquad w_j\ge0\ \ (c^*_j=\lvert R_j\rvert,\ j\ne Q),\\
&w_j=0\ \ (0<c^*_j<\lvert R_j\rvert),\qquad \sigma_Qw_Q\ge1,\qquad \varepsilon^+,\varepsilon^-\ge0。
\end{aligned}$$
可行解 $(\varepsilon^+,\varepsilon^-)$ 给出的 $\varepsilon$ 都是 $Q$ 的证书（§5.4）；反之，任一证书乘以适当正数后即为可行解。

### 定理 21（全幺模结构的最少线索数是线性规划的最优值）

**命题**：若 $A_X$ 全幺模且 $X$ 钉死 $u\in Q$，则 $\mathrm{LP}_X(Q)$ 有最优解，最优值等于钉死 $u$ 的 $X$ 子集的最小大小；且存在最优顶点，其 $\varepsilon\in\{-1,0,1\}^X$，$\operatorname{supp}\varepsilon$ 为一个最小钉死集。取 $X=\overline{C}$（$A_{\overline{C}}$ 全幺模）得 $\mu(u)$，取 $X=C$ 得 $\mu_C(u)$。

**证明**：记 $m$ 为钉死 $u$ 的 $X$ 子集的最小大小，$v$ 为最优值。

（$v\le m$）取大小为 $m$ 的钉死集 $Y\subseteq X$，它是极小的。$A_Y$ 是 $A_X$ 的行子矩阵，由 §1.3 事实 1 全幺模。由定理 18，存在支撑为 $Y$ 的证书 $\varepsilon\in\{-1,0,1\}^X$；$w_Q$ 是非零整数且符号与 $\sigma_Q$ 相同，故 $\sigma_Qw_Q\ge1$。令 $\varepsilon^\pm=\max(\pm\varepsilon,0)$，得到目标值为 $m$ 的可行解。

（$v\ge m$）规划加入松弛变量后的约束矩阵由 $A_X^{\mathsf T}$、$-A_X^{\mathsf T}$ 与只含一个 $\pm1$ 的松弛列拼成；由事实 1 它全幺模，右端为整数。可行域含于非负象限，不含直线，目标在其上 $\ge0$，故存在最优顶点，由 Hoffman–Kruskal 定理它是整数点。设 $(\varepsilon^+,\varepsilon^-)$ 为整数最优顶点。若某个 $t$ 同时有 $\varepsilon^+_t,\varepsilon^-_t\ge1$，两者同减 $1$ 仍可行而目标减少 $2$，与最优性矛盾；所以 $\sum_t(\varepsilon^+_t+\varepsilon^-_t)=\sum_t\lvert\varepsilon_t\rvert$。$\varepsilon$ 是整数证书，由引理 C，$\operatorname{supp}\varepsilon$ 钉死 $u$，于是
$$m\le\lvert\operatorname{supp}\varepsilon\rvert\le\textstyle\sum_t\lvert\varepsilon_t\rvert=v。$$
两式合起来得 $v=m$，且上式各处取等号：$\lvert\varepsilon_t\rvert\in\{0,1\}$，$\operatorname{supp}\varepsilon$ 大小为 $m$，是最小钉死集。∎

**算法与复杂度**：$\mathrm{LP}_X(Q)$ 有 $2\lvert X\rvert$ 个主变量和不超过区域数的约束，可在多项式时间内求解（内点法或椭球法）；实际使用单纯形法，其返回的最优解就是顶点，在全幺模结构中直接给出 $\{0,\pm1\}$ 推导与一个最小钉死集。实现为 `scripts/junction-lp.cjs` 的 `certificateLP`，采用 Bland 规则的两阶段单纯形。定理 10 的可达集和定理 13 的最小割，是该规划在二部结构上的组合解法。

判定 $A_X$ 是否全幺模本身也有多项式算法，基于 P. D. Seymour 的正则拟阵分解（「Decomposition of regular matroids」，*J. Combin. Theory Ser. B* 28(3)，1980，305–359）；`scripts/junction-parts.cjs` 使用的 Ghouila-Houri 判据是指数时间的，只适合摆法大小的矩阵。

### 定理 22（线性钉死与整数钉死）

称 $X$ **线性钉死** $Q$，若 $c_Q$ 在实多面体 $P_X=\{c:A_Xc=n_X,\ 0\le c\le\lvert\cdot\rvert\}$ 上恒等于 $c^*_Q$。

**命题**：(i) $X$ 线性钉死 $Q$，当且仅当存在支撑含于 $X$ 的实数证书，即 $\mathrm{LP}_X(Q)$ 可行。(ii) 线性钉死蕴含钉死；$A_X$ 全幺模时二者等价。

**证明**：(i) 充分性：设实数证书 $\varepsilon$ 的支撑 $Y\subseteq X$。引理 C 的证明对所有满足 $Y$ 的实向量 $c$ 成立，$P_X\subseteq P_Y$，故 $c_Q$ 在 $P_X$ 上恒为 $c^*_Q$。必要性：$c_Q$ 在 $P_X$ 上恒为 $c^*_Q$，则对定理 18 证明 (b) 中定义的锥 $T$ 的每个方向 $d$，有 $\sigma_Qd_Q\le0$；该步与其后的 Farkas 论证都不依赖全幺模，得到支撑含于 $X$ 的实数证书。(ii) 整数可行点都在 $P_X$ 中，故线性钉死蕴含钉死。全幺模时，定理 18 证明 (b) 已说明钉死蕴含线性钉死。∎

**推导的三个层次**：对被 $\overline{C}$ 钉死的格 $u\in Q$，令 $\mu_{\mathrm{lin}}(u)$ 为实数证书支撑的最小大小（不存在实数证书时为 $+\infty$）。由引理 C，$\mu(u)\le\mu_{\mathrm{lin}}(u)$。据此把一步推导分为：

1. **$\pm1$ 推导**：存在支撑大小为 $\mu(u)$ 的 $\{0,\pm1\}$ 证书。全幺模结构中每个钉死格都属于此层（定理 18、19）。
2. **加权线性推导**：$\mu_{\mathrm{lin}}(u)=\mu(u)$，但最小支撑的证书都含 $\pm1$ 以外的权（如 $\tfrac12$ 或 $2$）。
3. **整数推导**：$\mu_{\mathrm{lin}}(u)>\mu(u)$。任何最少线索的推导都必须利用雷数为整数这一事实，即分情况讨论或奇偶性论证；只用线性组合无法以 $\mu(u)$ 条线索得出结论。

第 2、3 层只出现在非全幺模结构中。`test/junction-theory/` 在 300 个非全幺模的 $5\times5$ 随机棋盘上，找到 8 个格不被全部线索线性钉死（$\mu_{\mathrm{lin}}=+\infty$，属于第 3 层），另有 26 个格的规划最优值与 $\mu_C(u)$ 不相等，两个方向都出现：最优值小于 $\mu_C$ 时证书含 $\tfrac12$ 权，最优值大于 $\mu_C$ 时证书含权 $2$ 或支撑多于 $\mu_C$。因此在非全幺模结构中，规划最优值既不是 $\mu$ 的上界也不是下界；但规划解的支撑总钉死目标（引理 C），是 $\mu$ 的一个上界。

**一般结构的可用界**：对任意结构，$\lvert W(u)\rvert\le\mu(u)\le\lvert\operatorname{supp}\varepsilon\rvert$，其中 $W(u)$ 由定理 8 用 $\lvert\overline{C}\rvert$ 次可行性检验求得，$\varepsilon$ 为 $\mathrm{LP}_{\overline{C}}(Q)$ 的任一可行解。两端相等时即得精确值；不相等时，精确值需在二者之间搜索。

`test/junction-theory/` 在 300 个 $A_C$ 全幺模的 $5\times5$ 随机棋盘上，确认 1283 个钉死格的规划最优值都等于 $\mu_C(u)$、最优解都是 $\{0,\pm1\}$ 向量；在 300 个 $A_{\overline{C}}$ 全幺模的 $4\times5$ 棋盘上，确认 1829 个钉死格的规划最优值都等于 $\mu(u)$，其中 190 个只有借助总雷数才取到最小值。

### 5.7 一般结构

本节不假设全幺模。

**计算复杂度（已发表结果，本文不重复证明）**：

- R. Kaye，「Minesweeper is NP-complete」，*The Mathematical Intelligencer* 22(2)，2000，9–15，doi:10.1007/BF03025367。证明：给定公开状态，判定是否存在与之相容的布局（扫雷一致性问题）是 NP 完全的。
- A. Scott、U. Stege、I. van Rooij，「Minesweeper may not be NP-complete but is hard nonetheless」，*The Mathematical Intelligencer* 33(4)，2011，5–17，doi:10.1007/s00283-011-9256-x。证明：在已知公开状态相容的前提下，判定一个格是否被确定（即本文的「$\overline{C}$ 钉死 $u$」）是 coNP 完全的。

由后者，「$\mu(u)$ 是否有限」已是 coNP 难的；除非 $\mathrm{P}=\mathrm{NP}$，一般结构上不存在计算 $\mu(u)$ 的多项式算法。因此本节不追求一般结构的全局算法，而给出精确的对偶刻画、能在零件内部离线计算并在嵌入后保持不变的精确计数（定理 24），以及按交互结构分解的精确算法（定理 26）。

### 定理 23（冲突集对偶）

设 $u$ 被 $\overline{C}$ 钉死。对布局 $x$ 令 $\operatorname{viol}(x)=\{t\in\overline{C}:x\text{ 不满足 }t\}$。令 $\mathcal{K}(u)$ 为集族 $\{\operatorname{viol}(x):x\in\{0,1\}^U,\ x_u\ne x^*_u\}$ 中按包含关系极小的元素，称为 $u$ 的极小冲突集。

**命题**：(i) $\varnothing\notin\mathcal{K}(u)$。(ii) $X\subseteq\overline{C}$ 钉死 $u$，当且仅当 $X$ 与每个 $K\in\mathcal{K}(u)$ 相交。因此 $\mu(u)$ 是 $\mathcal{K}(u)$ 的最小命中集的大小。

**证明**：(i) 若某个翻转 $u$ 的布局 $x$ 满足 $\operatorname{viol}(x)=\varnothing$，则它满足 $\overline{C}$，与 $u$ 被钉死矛盾。(ii) $X$ 钉死 $u$，当且仅当每个翻转 $u$ 的布局都违反 $X$ 中至少一个条件，即对每个这样的 $x$ 都有 $X\cap\operatorname{viol}(x)\ne\varnothing$。集族中每个元素都包含某个极小元素，而与极小元素相交的集合必与包含它的元素相交，故只需对 $\mathcal{K}(u)$ 检验。∎

**推论 23.1（下界）**：若 $K_1,\dots,K_p\in\mathcal{K}(u)$ 两两不交，则 $\mu(u)\ge p$。定理 8 的 $W(u)$ 恰为 $\mathcal{K}(u)$ 中的单元素集之并，所以 $\lvert W(u)\rvert\le\mu(u)$ 是本推论的特例。

### 定理 24（零件内的精确计数）

设 $S\subseteq C$，$\mathcal{Q}_S$ 与私有类如定理 5.2、15。记 $U_S=\bigcup_{t\in S}N(t)\cap U$。对 $U_S$ 上的取值 $y$，令 $\operatorname{viol}_S(y)=\{t\in S:y\text{ 不满足 }t\}$。设 $S$ 钉死 $u\in U_S$，令 $\mathcal{K}_S(u)$ 为集族 $\{\operatorname{viol}_S(y):y_u\ne x^*_u\}$ 的极小元素，$\mu_S(u)$ 为钉死 $u$ 的 $S$ 子集的最小大小。

**命题**：若每个 $K\in\mathcal{K}_S(u)$ 都等于某个 $\operatorname{viol}_S(y)$，其中 $y$ 只在私有类的格上与 $x^*$ 不同，则
$$\mu_C(u)=\mu_S(u)。$$
若此外存在非空外部区域 $E$，且上述每个 $y$ 的雷数差 $\Delta=\sum_{U_S}y-\sum_{U_S}x^*$ 都满足 $c^*_E-\lvert E\rvert\le\Delta\le c^*_E$，则 $\mu(u)=\mu_S(u)$。

**证明**：（$\le$）由定理 5.2，钉死 $u$ 的 $S$ 子集在公开状态中仍钉死 $u$，故 $\mu_C(u)\le\mu_S(u)$，同理 $\mu(u)\le\mu_S(u)$。

（$\ge$）对 $K\in\mathcal{K}_S(u)$ 取假设中的 $y$，令 $x$ 在 $U_S$ 上等于 $y$、在其余格上等于 $x^*$。$y$ 改动的格都是私有格，不与 $C\setminus S$ 中任何线索相邻，所以 $C\setminus S$ 的条件都成立，$\operatorname{viol}(x)\cap C=K$。设 $X\subseteq C$ 钉死 $u$。由定理 23，$X\cap K\ne\varnothing$，又 $K\subseteq S$，故 $(X\cap S)\cap K\ne\varnothing$。这对每个 $K\in\mathcal{K}_S(u)$ 成立；对模块 $S$ 应用定理 23，$X\cap S$ 在模块中钉死 $u$，从而 $\lvert X\rvert\ge\lvert X\cap S\rvert\ge\mu_S(u)$。计入总雷数时，在 $E$ 中选 $c^*_E-\Delta$ 个雷，$x$ 还满足 $t_0$，于是 $\operatorname{viol}(x)=K$；对 $X\subseteq\overline{C}$ 重复上述论证，得 $\lvert X\rvert\ge\lvert X\cap S\rvert\ge\mu_S(u)$。∎

**与定理 15 的关系**：若每条 $t\in S$ 都有局部见证，则每个 $\{t\}$ 都是可私有实现的冲突集；任何冲突集都非空，含有某个单元素冲突集，所以 $\mathcal{K}_S(u)=\{\{t\}:t\in S\}$，$\mu_S(u)=k$。定理 15 是定理 24 的特例。定理 24 不要求全部 $k$ 条线索都必需，也不要求全幺模；$\mu_S(u)$ 只依赖模块本身，可对 47 种摆法离线计算，嵌入棋盘时只需检查私有实现与总数条件。

### 定理 25（推导层次与真实布局无关）

**命题**：设 $X$ 钉死 $Q$。$\mathrm{LP}_X(Q)$ 是否可行，只取决于 $A_X$、$n_X$ 与区域容量，与选取 $P_X$ 中哪个满足 $c_Q=c^*_Q$ 的整数点作为 $c^*$ 无关。

**证明**：由定理 22(i)，可行当且仅当 $c_Q$ 在 $P_X$ 上恒为常数。定理 22(i) 的证明对 $P_X$ 中任一满足 $c_Q$ 取该常数的整数点都成立。∎

因此零件的推导层次是摆法与数值的性质，可以写入摆法表：`scripts/junction-parts.cjs` 对每个封闭零件任取一个可行向量作为 $c^*$ 求解证书规划。`test/junction-theory/` 对 $k\ge3$ 且不超过 11 个区域的摆法抽取 2000 余组数值与区域，比较两个不同可行向量下的可行性，结果一致。

**非全幺模摆法中封闭零件的推导层次**（模块单独存在，按定理 22 分层；括号内为含该层零件的摆法数）：

| $k$ | 加权线性推导 | 整数推导 | 目标为 $k$ 集合区域的加权线性推导 |
|---|---:|---:|---:|
| 3 | 0（0） | 22（3） | 0 |
| 4 | 58（4） | 8（3） | 10 |
| 5 | 0（0） | 194（6） | 0 |
| 6 | 268（5） | 20（2） | 32 |
| 7 | 24（1） | 100（2） | 4 |
| 8 | 80（1） | 0（0） | 8 |

表中的数为（数值，目标区域）组数。由表可读出：

1. 3 集合和 5 集合摆法的复杂零件全部是整数推导，即需要分情况讨论；不存在只需加权线性组合的复杂零件。
2. 目标为 $k$ 集合区域（共同覆盖格）的复杂零件共 54 组，全部属于加权线性推导，没有一组是整数推导。整数推导的目标总在共同覆盖格以外的区域。
3. 摆法表的 `parts.weighted`、`parts.integer`、`parts.weightedHub` 字段记录上表数据。

`test/junction-theory/` 在随机小盘上逐格检验定理 23 的对偶（1500 个钉死格）与推论 23.1；把 $k=2$～$6$ 的摆法放在 $7\times7$ 棋盘中央，随机布置其余雷位与 0～2 条外部线索，取满足定理 24 条件的 200 例（其中逾 30 例为非全幺模摆法、逾 30 例 $\mu_S<k$），逐格穷举确认 $\mu_C(u)=\mu_S(u)$。定理 24 计入总雷数的情形未单独检验，其证明与定理 20 相同。

### 定理 26（两组线索的边界合成）

本定理不计总雷数。把 $C$ 划分为 $G_a$、$G_b$。拥有者与两组都相交的区域称为边界区域，其集合记为 $\mathcal{B}$；拥有者只在 $G_a$ 中的区域称为 $a$ 的内部区域，$b$ 同理。区域雷数向量 $c$ 在 $\mathcal{B}$ 上的限制记为 $c|_{\mathcal{B}}$，所有满足容量约束的限制组成有限集 $V_{\mathcal{B}}$。设 $u\in Q$ 被 $C$ 钉死，$Q$ 是 $a$ 的内部区域或边界区域。对 $X_a\subseteq G_a$、$X_b\subseteq G_b$ 定义
$$\Phi_a(X_a)=\{c|_{\mathcal{B}}:\ c\text{ 满足 }X_a,\ c_Q\ne c^*_Q\},\qquad \Phi_b(X_b)=\{c|_{\mathcal{B}}:\ c\text{ 满足 }X_b\},$$
其中 $c$ 取遍满足容量约束的整数向量。

**命题**：$X_a\cup X_b$ 钉死 $u$，当且仅当 $\Phi_a(X_a)\cap\Phi_b(X_b)=\varnothing$。因此
$$\mu_C(u)=\min\{\lvert X_a\rvert+\lvert X_b\rvert:\ \Phi_a(X_a)\cap\Phi_b(X_b)=\varnothing\}。$$

**证明**：$X_a$ 的条件只涉及边界区域与 $a$ 的内部区域，$X_b$ 的条件只涉及边界区域与 $b$ 的内部区域；条件 $c_Q\ne c^*_Q$ 只涉及 $a$ 的内部区域或边界区域。两组内部区域互不相交，外部区域不受任何条件约束。所以，存在满足 $X_a\cup X_b$ 且 $c_Q\ne c^*_Q$ 的 $c$，当且仅当存在边界取值 $s$，使 $a$ 一侧能以 $s$ 为边界完成翻转并满足 $X_a$，且 $b$ 一侧能以 $s$ 为边界满足 $X_b$，即 $s\in\Phi_a(X_a)\cap\Phi_b(X_b)$。由定理 2.3，$X_a\cup X_b$ 钉死 $u$ 当且仅当这样的 $c$ 不存在。∎

**推论 26.1（叶子组的摘要）**：对 $\Psi\subseteq V_{\mathcal{B}}$ 令
$$g_b(\Psi)=\min\{\lvert X_b\rvert:\ X_b\subseteq G_b,\ \Phi_b(X_b)\subseteq\Psi\}$$
（无解时为 $+\infty$）。则
$$\mu_C(u)=\min_{X_a\subseteq G_a}\Bigl(\lvert X_a\rvert+g_b\bigl(V_{\mathcal{B}}\setminus\Phi_a(X_a)\bigr)\Bigr)。$$

**证明**：由定理 26，$X_a\cup X_b$ 钉死 $u$ 当且仅当 $\Phi_b(X_b)\subseteq V_{\mathcal{B}}\setminus\Phi_a(X_a)$。固定 $X_a$ 后，对 $X_b$ 取最小即得 $g_b$。∎

**含义**：$g_b$ 只依赖 $G_b$ 一侧的条件、数值与边界区域容量，与 $G_a$ 一侧如何构造无关。因此一个只经边界区域与其余部分相接的零件，对最少线索数的全部影响由函数 $g_b$ 概括，可以离线计算并随零件存储。若线索组的交互超图（定理 7）是树，从叶子开始逐个用摘要代替叶子组，即得精确的 $\mu_C(u)$。每一步的代价对该组线索数与边界取值数是指数的，对组数是线性的；边界区域少、容量小时可行。这与 §5.7 开头的复杂度结论不矛盾：一般棋盘的交互结构不保证是窄边界的树。

`test/junction-theory/` 在随机小盘上把线索随机分成两组，对 600 个钉死格（其中逾 300 个存在边界区域）比较定理 26 的合成值与逐格穷举的 $\mu_C(u)$，结果一致。

### 定理 27（计入总雷数的边界合成）

沿用定理 26 的分组与记号，$U$ 取全部未开格，$E$ 为外部区域，$O=\lvert E\rvert$（无外部区域时 $O=0$）。对区域雷数向量 $c$，令 $\sigma_a(c)$、$\sigma_b(c)$ 分别为 $a$、$b$ 内部区域的雷数之和。下面的 $c$ 只取非外部区域的坐标，并满足容量约束。对 $s\in V_{\mathcal{B}}$ 记 $\lvert s\rvert=\sum_Rs_R$。设 $u\in Q$ 被 $\overline{C}$ 钉死。

- 若 $Q$ 是 $a$ 的内部区域或边界区域，令
  $$\Phi^+_a(X_a)=\{(c|_{\mathcal{B}},\sigma_a(c)):\ c\text{ 满足 }X_a,\ c_Q\ne c^*_Q\},\qquad J=\{0,1,\dots,O\}。$$
- 若 $Q=E$，令 $\Phi^+_a(X_a)=\{(c|_{\mathcal{B}},\sigma_a(c)):\ c\text{ 满足 }X_a\}$，$J=\{0,1,\dots,O\}\setminus\{c^*_E\}$。

对 $b$ 一侧令 $\Phi^+_b(X_b)=\{(c|_{\mathcal{B}},\sigma_b(c)):\ c\text{ 满足 }X_b\}$。

**命题**：

1. 若 $Q\ne E$，则 $X_a\cup X_b$ 钉死 $u$ 当且仅当 $\Phi_a(X_a)\cap\Phi_b(X_b)=\varnothing$（即定理 26）。若 $Q=E$，则不含 $t_0$ 的线索集都不钉死 $u$。
2. $X_a\cup X_b\cup\{t_0\}$ 钉死 $u$，当且仅当不存在 $s\in V_{\mathcal{B}}$ 与整数 $x,y$，使
   $$(s,x)\in\Phi^+_a(X_a),\qquad(s,y)\in\Phi^+_b(X_b),\qquad M-\lvert s\rvert-x-y\in J。$$
3. 因此 $\mu(u)$ 等于下列两项的最小值：$Q\ne E$ 时满足第 1 条的 $\lvert X_a\rvert+\lvert X_b\rvert$ 的最小值；满足第 2 条的 $\lvert X_a\rvert+\lvert X_b\rvert+1$ 的最小值。

**证明**：1. 不含 $t_0$ 时外部区域不受约束，$Q\ne E$ 的情形即定理 26。$Q=E$ 时 $O\ge1$，$E$ 中的格不与任何线索相邻，$c_E$ 可在 $0$ 到 $O$ 间任取而不影响任何线索条件；由定理 2.3，$u$ 不被钉死。

2. 设布局满足 $X_a\cup X_b\cup\{t_0\}$ 且翻转 $u$，其区域雷数为 $c$，外部雷数为 $e=c_E$。$X_a$ 只涉及边界与 $a$ 内部区域，$X_b$ 只涉及边界与 $b$ 内部区域，所以 $(c|_{\mathcal{B}},\sigma_a(c))\in\Phi^+_a(X_a)$、$(c|_{\mathcal{B}},\sigma_b(c))\in\Phi^+_b(X_b)$；$t_0$ 给出 $e=M-\lvert c|_{\mathcal{B}}\rvert-\sigma_a(c)-\sigma_b(c)$，且 $0\le e\le O$；$Q=E$ 时翻转 $u$ 还要求 $e\ne c^*_E$。故三条件成立。反之，若 $(s,x)$ 由向量 $c^{(a)}$ 实现、$(s,y)$ 由 $c^{(b)}$ 实现，取 $c$ 在边界上等于 $s$、在 $a$ 内部区域上等于 $c^{(a)}$、在 $b$ 内部区域上等于 $c^{(b)}$，外部雷数取 $e=M-\lvert s\rvert-x-y\in J$。两组内部区域不相交，$c$ 满足 $X_a\cup X_b$；总雷数为 $\lvert s\rvert+x+y+e=M$；$Q\ne E$ 时 $c_Q=c^{(a)}_Q\ne c^*_Q$，$Q=E$ 时 $e\ne c^*_E$。由定理 2.2 可在各区域内选出具体雷格，得到满足 $X_a\cup X_b\cup\{t_0\}$ 且翻转 $u$ 的布局。由定理 2.3，钉死当且仅当这样的布局不存在。

3. 钉死集或不含 $t_0$，或含 $t_0$，分别由第 1、2 条刻画。∎

**推论 27.1（计入总雷数的叶子摘要）**：对 $\Psi\subseteq V_{\mathcal{B}}\times\mathbb{Z}$ 令
$$g^+_b(\Psi)=\min\{\lvert X_b\rvert:\ X_b\subseteq G_b,\ \Phi^+_b(X_b)\subseteq\Psi\}。$$
对给定的 $X_a$，令 $\Psi(X_a)=\{(s,y):\ \text{不存在 }(s,x)\in\Phi^+_a(X_a)\text{ 使 }M-\lvert s\rvert-x-y\in J\}$。则第 2 条的最小值为 $\min_{X_a}\bigl(\lvert X_a\rvert+1+g^+_b(\Psi(X_a))\bigr)$。证明同推论 26.1。

**含义**：总雷数是各组雷数之和，可加性使它能沿交互树传递：合并两组时，新组的摘要记录「边界取值 $\to$ 内部雷数之和的可能值」，内部和取值在 $0$ 与内部格数之间。与定理 26 相比，摘要多出一个整数坐标，代价增加的因子不超过该组内部格数加一。外部区域只出现在最后一步的窗口 $J$ 中，不需要分到任何组。由第 1 条，外部区域中的格只能借助总雷数推出，它的每个钉死集都含 $t_0$，最少线索数至少为 $1$。

`test/junction-theory/` 在随机 $4\times5$ 小盘上把线索随机分成两组，对 1506 个被 $\overline{C}$ 钉死的格（其中 243 个只有借助总雷数才取到最少线索数、43 个位于外部区域）比较定理 27 的合成值与逐格穷举的 $\mu(u)$，结果一致。

### 5.8 摘要的规模

推论 26.1 的摘要 $g_b$ 定义在 $V_{\mathcal{B}}$ 的全部子集上，若按定义逐个存储，规模为 $2^{\lvert V_{\mathcal{B}}\rvert}$；而 $\lvert V_{\mathcal{B}}\rvert=\prod_{R\in\mathcal{B}}(\lvert R\rvert+1)$ 本身对边界区域数是指数的。本节说明实际只需存储一个短得多的列表，并在全幺模条件下给出显式上界。

### 定理 28（全幺模一侧的边界取值集合没有空洞）

设 $X_b\subseteq G_b$。令 $\mathcal{R}_b$ 为至少被 $G_b$ 中一条线索拥有的区域（即边界区域与 $b$ 的内部区域），$A_b$ 为以 $X_b$ 为行、$\mathcal{R}_b$ 为列的关联矩阵，
$$P_b=\{c\in\mathbb{R}^{\mathcal{R}_b}:\ A_bc=n_{X_b},\ 0\le c\le\lvert\cdot\rvert\}，$$
$\pi$ 为到边界坐标的投影。

**命题**：若 $A_b$ 全幺模，则
$$\Phi_b(X_b)=\pi(P_b)\cap\mathbb{Z}^{\mathcal{B}}。$$
对 $a$ 一侧，若 $A_a$ 全幺模，同样有 $\Phi_a(X_a)=\pi(P'_a)\cap\mathbb{Z}^{\mathcal{B}}$，其中 $P'_a$ 在 $P_a$ 上加入翻转条件 $c_Q\ge1$（$c^*_Q=0$ 时）或 $c_Q\le\lvert Q\rvert-1$（$c^*_Q=\lvert Q\rvert$ 时）。

**证明**：$X_b$ 的条件只涉及 $\mathcal{R}_b$ 中的区域，其余区域的坐标可在容量内任取，故 $\Phi_b(X_b)$ 等于 $P_b$ 中整数点的边界投影，左边含于右边。反之，设 $s\in\pi(P_b)\cap\mathbb{Z}^{\mathcal{B}}$，则多面体 $P_b\cap\{c:c_{\mathcal{B}}=s\}$ 非空。它由矩阵 $A_b$、单位矩阵（容量）与边界坐标的单位行组成的系统定义；由 §1.3 事实 1，加入单位行保持全幺模，右端都是整数。该多面体有界且非空，由事实 2 有整数顶点 $c$，于是 $s=c_{\mathcal{B}}\in\Phi_b(X_b)$。翻转条件也是单位行，$a$ 一侧的证明相同。∎

**含义**：全幺模一侧的边界取值集合是一个多面体的全部整数点，可以用线性不等式描述，「两侧取值集合是否相交」可以用一个线性规划判定，不必枚举 $V_{\mathcal{B}}$。单个边界区域时，$\Phi_b(X_b)$ 是一个整数区间。

**条件不可去掉**：非全幺模结构中，区域雷数的取值集合可以有空洞。$5\times5$ 棋盘上的一个例子（`test/junction-theory/` 复现）：线索为第 $0,2,4,9,11,12,13,16,19$ 格（按行优先编号），底行的区域 $\{20,21,22\}$ 在全部线索下的雷数只能取 $0$ 或 $2$，取不到 $1$；对应的关联矩阵不是全幺模的。这类空洞很少见：对 75639 个随机 $5\times5$ 公开状态的 863440 次区域检验中只出现 3 次；47 种摆法单独存在时，对全部数值与区域共 373979 次检验，无论是否全幺模都没有空洞。

### 定理 29（帕累托摘要）

令 $L_b$ 为二元组集合 $\{(\lvert X_b\rvert,\Phi_b(X_b)):X_b\subseteq G_b\}$ 中按如下偏序的极小元素：$(m,\Phi)\preceq(m',\Phi')$ 当且仅当 $m\le m'$ 且 $\Phi\subseteq\Phi'$；相等的二元组只保留一个。

**命题**：(i) 对每个 $\Psi\subseteq V_{\mathcal{B}}$，
$$g_b(\Psi)=\min\{m:\ (m,\Phi)\in L_b,\ \Phi\subseteq\Psi\}。$$
(ii) $L_b$ 中各条目的取值集合两两不同，且都包含真实边界取值 $c^*_{\mathcal{B}}$。(iii) $\lvert L_b\rvert\le 2^{\lvert G_b\rvert}$。

**证明**：(i) 若 $\Phi_b(X_b)\subseteq\Psi$，存在 $(m,\Phi)\in L_b$ 满足 $m\le\lvert X_b\rvert$、$\Phi\subseteq\Phi_b(X_b)\subseteq\Psi$，故右边不大于 $g_b(\Psi)$；$L_b$ 的每个条目都由某个 $X_b$ 实现，故右边不小于 $g_b(\Psi)$。(ii) 两个条目取值集合相同时，线索数较大者被另一个支配；$c^*$ 满足一切条件，故 $c^*_{\mathcal{B}}\in\Phi_b(X_b)$。(iii) 每个条目由不同的 $X_b$ 实现。∎

**推论 29.1（单个边界区域的显式上界）**：若只有一个边界区域 $R$，容量 $\kappa=\lvert R\rvert$，且对每个 $X_b$ 都有 $A_b$ 全幺模（只需 $A_{G_b}$ 全幺模，由事实 1），则
$$\lvert L_b\rvert\le\Bigl\lfloor\frac{(\kappa+2)^2}{4}\Bigr\rfloor。$$
结合定理 3：$R$ 为二集合区域时 $\kappa\le4$，$\lvert L_b\rvert\le9$；三、四集合区域时 $\kappa\le2$，$\lvert L_b\rvert\le4$；五集合以上时 $\kappa=1$，$\lvert L_b\rvert\le2$。

**证明**：由定理 28，每个 $\Phi_b(X_b)$ 是整数区间 $[\ell,h]\subseteq[0,\kappa]$；由定理 29(ii)，它们两两不同且都含 $v=c^*_R$。这样的区间满足 $0\le\ell\le v\le h\le\kappa$，共 $(v+1)(\kappa-v+1)\le\lfloor(\kappa+2)^2/4\rfloor$ 个（乘积在 $v=\kappa/2$ 附近最大）。∎

**实测规模**：`test/junction-theory/` 在 300 个随机划分的小盘上计算 $L_b$：边界取值数 $\lvert V_{\mathcal{B}}\rvert$ 平均 107、最大 2048；完整摘要条目（即 $2^{\lvert G_b\rvert}$）平均 20.6；$L_b$ 平均 8.51 条、最大 36 条。测试同时确认 $L_b$ 与完整摘要在随机的 $\Psi$ 上给出相同的 $g_b$，并在 528 次检验中确认全幺模一侧满足定理 28；推论 29.1 的上界在样本中的单边界全幺模情形下成立，这类样本只有 4 个，上界的依据是上面的证明。

**对零件存储的含义**：一个只经少量边界区域与外界相接的零件，摘要只需存 $L_b$，其条目数受零件线索数 $\lvert G_b\rvert$ 限制，与边界取值数无关；零件内部全幺模时，每个条目是一个整数多面体，可用不等式存储，单边界时为一个区间。定理 27 的摘要多出内部雷数之和一个坐标，定理 29 的论证照样成立（把 $\Phi_b$ 换成 $\Phi^+_b$）；但加入「内部和」这一行后矩阵是否仍全幺模需另行验证，定理 28 不能直接套用。

### 引理 D（整数同号分解）

**命题**：设 $M$ 全幺模，$\delta\in\ker M\cap\mathbb{Z}^n$。则 $\delta=g_1+\dots+g_p$，其中每个 $g_i\in\{0,\pm1\}^n$ 是 $\ker M$ 的初等向量，且与 $\delta$ 同号。

**证明**：对 $\lVert\delta\rVert_1$ 归纳，$\delta=0$ 时取 $p=0$。$\delta\ne0$ 时，由引理 B(ii) 存在与 $\delta$ 同号的初等向量，由引理 B(i) 可缩放为 $g\in\{0,\pm1\}^n$。$g_j\ne0$ 时 $\delta_j$ 是同号的非零整数，$\lvert\delta_j\rvert\ge1$，故 $\delta-g$ 是与 $\delta$ 同号的整数核向量，且 $\lVert\delta-g\rVert_1=\lVert\delta\rVert_1-\lVert g\rVert_1$。对 $\delta-g$ 用归纳假设。∎

### 定理 30（内部雷数之和的间隔）

沿用定理 27 的记号。固定 $X_b\subseteq G_b$ 与 $s\in\Phi_b(X_b)$，令 $\Sigma_b(s)=\{y:(s,y)\in\Phi^+_b(X_b)\}$。记 $A_I$ 为以 $X_b$ 为行、以 $b$ 的内部区域为列的关联矩阵，$\rho=\operatorname{rank}A_I$，$\gamma_b=\max(1,\rho-1)$。

**命题**：若 $A_I$ 全幺模，则 $\Sigma_b(s)$ 中相邻两个取值之差不超过 $\gamma_b$；其最小值与最大值等于线性规划
$$\min/\max\ \mathbf{1}^{\mathsf T}c_I\quad\text{s.t.}\quad A_Ic_I=n_{X_b}-A_{\mathcal{B}}s,\ \ 0\le c_I\le\lvert\cdot\rvert$$
的最优值。$a$ 一侧加入翻转条件后结论相同。

**证明**：边界取值固定为 $s$ 后，$b$ 内部区域的可行雷数向量恰为多面体 $P_s=\{c_I:A_Ic_I=n_{X_b}-A_{\mathcal{B}}s,\ 0\le c_I\le\lvert\cdot\rvert\}$ 中的整数点，$\Sigma_b(s)$ 是这些点的坐标和。

(间隔) 取 $\Sigma_b(s)$ 中的 $y<y'$，分别由整数点 $c,c'\in P_s$ 实现。$\delta=c'-c$ 是 $A_I$ 的整数核向量，由引理 D 写成同号的 $\{0,\pm1\}$ 初等向量之和 $g_1+\dots+g_p$。同号性保证任意部分和 $c+\sum_{i\in T}g_i$ 都介于 $c$ 与 $c'$ 之间，因而都是 $P_s$ 的整数点。把 $\mathbf{1}^{\mathsf T}g_i>0$ 的项排在前、其余在后依次加上，坐标和先单调上升、再单调下降，到 $y'$ 结束，每步变化 $\lvert\mathbf{1}^{\mathsf T}g_i\rvert$。所以 $[y,y']$ 中 $\Sigma_b(s)$ 的相邻取值之差不超过 $\max_i\lvert\mathbf{1}^{\mathsf T}g_i\rvert$。

(单步的界) 设 $g$ 是 $A_I$ 的 $\{0,\pm1\}$ 初等向量，$P$、$N$ 为其正、负支撑。若 $N=\varnothing$，则 $A_Ig=0$ 且 $g\ge0$，$g$ 支撑中的列都是零列；由极小性 $g$ 只有一个非零分量，$\lvert\mathbf{1}^{\mathsf T}g\rvert=1$。$P=\varnothing$ 时同理。否则 $\lvert P\rvert,\lvert N\rvert\ge1$。由引理 B(i) 的证明，支撑大小为 $\operatorname{rank}(A_I)_T+1\le\rho+1$，故 $\lvert\mathbf{1}^{\mathsf T}g\rvert=\bigl\lvert\lvert P\rvert-\lvert N\rvert\bigr\rvert\le\lvert P\rvert+\lvert N\rvert-2\le\rho-1$。

(最值) $A_I$ 全幺模，右端为整数，$P_s$ 的顶点都是整数点（§1.3 事实 2）；线性目标的最优值在顶点取到。翻转条件只改变一个区域的上下界，仍是整数盒约束，以上论证不变。∎

**推论 30.1（区间摘要）**：设两侧的 $A_I$ 都全幺模，$Q\ne E$，且外部区域格数满足 $O+1\ge\max(\gamma_a,\gamma_b)$。则定理 27 第 2 条的「不存在」等价于：不存在 $s\in\Phi_a(X_a)\cap\Phi_b(X_b)$，使
$$\bigl[\min\Sigma_a(s)+\min\Sigma_b(s),\ \max\Sigma_a(s)+\max\Sigma_b(s)\bigr]\ \cap\ \bigl[M-\lvert s\rvert-O,\ M-\lvert s\rvert\bigr]\ne\varnothing。$$
因此计入总雷数的摘要对每个边界取值只需存两个整数，可由线性规划求出。

**证明**：$\Sigma_a(s)+\Sigma_b(s)$ 包含 $(\Sigma_a(s)+\min\Sigma_b(s))\cup(\max\Sigma_a(s)+\Sigma_b(s))$，两段在 $\max\Sigma_a+\min\Sigma_b$ 处衔接，由定理 30，其相邻取值之差不超过 $\gamma=\max(\gamma_a,\gamma_b)$。一个含 $O+1\ge\gamma$ 个连续整数的窗口若与该和集的取值范围相交，要么含范围的端点，要么整体落在范围内部；后一种情形下窗口长度不小于最大间隔，必含和集中的点。反向显然。∎

**界的紧性**：作为 0/1 矩阵，$\gamma_b=\rho-1$ 可以取到。例如三条线索共同拥有一个容量为 1 的区域，且各有一个私有区域、彼此不共享其他区域，数值都为 1：矩阵为区间矩阵，全幺模，$\rho=3$；可行布局只有「共同区域有雷」与「三个私有区域各一雷」两种，内部和为 $1$ 或 $3$，间隔为 $2$。这种矩阵不能直接放到棋盘上：与同一格相邻的三条线索中，必有两条的邻域除该格外还有公共格。

**棋盘上的间隔也可以大于 1**：$5\times5$ 棋盘上取线索 A2=2、A3=1、A4=1、B4=2、B5=1、C5=2（列用字母、行用数字）。区域为 $\{\text{A1},\text{B1}\}$（A2 独有）、$\{\text{B2}\}$（A2、A3）、$\{\text{B3}\}$（A2、A3、A4、B4）、$\{\text{C3}\}$（B4 独有）、$\{\text{C4}\}$（B4、B5、C5）、$\{\text{D4},\text{D5}\}$（C5 独有）、$\{\text{A5}\}$（A4、B4、B5）。关联矩阵全幺模，但全部可行布局中被线索覆盖的格的雷数只取 $4$ 或 $6$，间隔为 $2$。因此推论 30.1 的外部区域条件不能去掉：若此局面没有外部区域（$O=0$）而 $M=5$，区间 $[4,6]$ 与窗口 $\{5\}$ 相交，区间摘要会误判为「总雷数不能钉死」，而实际上 $M=5$ 时局面不相容。外部区域满足 $O+1<\gamma$ 时，必须存储完整的内部和取值集合。

`test/junction-theory/` 复现上述 $5\times5$ 反例；并在随机 $4\times5$ 小盘上，对全幺模一侧的 7275 个内部和取值集合检验定理 30 的间隔上界，对两侧全幺模且满足推论 30.1 条件的 300 个钉死格（其中 24 个只有借助总雷数才取到最少线索数），用区间摘要合成的最少线索数与逐格穷举一致。随机搜索中间隔为 2 的全幺模局面出现频率约为千分之一（$5\times5$ 至 $7\times5$ 的 55000 个局面中 35 个）。

## 6 串联

引擎的整局回放（`engine/inference.js` 的 `verify`）分轮进行。每轮开始时，求出当前公开状态下被 $\overline{C}$ 钉死的全部格，作为本轮目标；随后逐步证明，已证明的格作为已知条件进入后续步骤，不计入线索数；本轮目标全部证明后，统一打开安全格，揭开的数值成为下一轮的线索。据此区分两种串联：**同轮串联**，后一步把前一步证明的格作为已知格；**跨轮串联**，后一步使用前一轮开格后揭开的数值。

对已知格集 $K\subseteq U$，称布局满足 $(X,K)$，若它满足 $X$ 且在 $K$ 上与 $x^*$ 一致。「$X$ 在 $K$ 下钉死 $u$」、$\mu_K(u)$、$W_K(u)$ 按 §1.2 与定理 8 的方式定义，只是把「满足 $X$」换成「满足 $(X,K)$」。定理 8 对 $W_K$ 同样成立，证明不变。

### 定理 31（带已知格的局部见证）

**命题**：设 $Z\subseteq C$，$t\in Z$，$K\subseteq U$。若存在布局 $x$，满足 $Z\setminus\{t\}$，在 $K$ 上以及在与 $C\setminus Z$ 中任一线索相邻的格上与 $x^*$ 一致，并且 $x_u\ne x^*_u$，则 $t\in W_{K,C}(u)$，其中 $W_{K,C}$ 表示只考虑 $C$ 的必需线索集。若 $x$ 还满足 $\sum_ux_u=M$，则 $t\in W_K(u)$。

**证明**：$C\setminus Z$ 中每条线索的邻域上 $x=x^*$，其条件成立；$Z\setminus\{t\}$ 由假设成立；$x$ 在 $K$ 上与 $x^*$ 一致。所以 $x$ 满足 $(C\setminus\{t\},K)$ 且翻转 $u$。∎

定理 15 是 $Z=S$、$K=\varnothing$ 的特例。$Z$ 可以大于单个零件：零件 $S_1$、$S_2$ 共享区域时，$S_1$ 中线索的见证若改动了共享区域，可用 $S_2$ 私有区域上的改动补偿 $S_2$ 的条件，取 $Z=S_1\cup S_2$ 应用定理 31。

### 定理 32（同轮已知格不增加线索数）

**命题**：对任意 $K\subseteq U$ 与被 $\overline{C}$ 钉死的格 $u$，
$$W_K(u)\subseteq W(u),\qquad\mu_K(u)\le\mu(u)。$$

**证明**：$t\in W_K(u)$ 的见证满足 $(\overline{C}\setminus\{t\},K)$ 且翻转 $u$，它也满足 $\overline{C}\setminus\{t\}$，故 $t\in W(u)$。若 $X$ 钉死 $u$，满足 $(X,K)$ 的布局是满足 $X$ 的布局的子集，故 $X$ 在 $K$ 下也钉死 $u$，从而 $\mu_K(u)\le\mu(u)$。∎

引擎同轮使用的已知格都被 $\overline{C}$ 钉死，定理 32 对任意 $K$ 都成立，无需这一条件。测试在随机小盘上抽取 400 组 $(u,K)$（$K$ 取自被钉死的其他格），检验 $W_K\subseteq W$ 与 $\mu_K\le\mu$，其中出现了 $\mu_K<\mu$ 的情形。

### 定理 33（跨轮的新数值必需）

设公开状态 $P$ 下 $\overline{C}$ 钉死的安全格集为 $V\ne\varnothing$、雷集为 $Q$。打开 $V$ 得到状态 $P'$：线索集为 $\overline{C}\cup V$，$V$ 中格的数值为 $x^*$ 在其邻域的雷数，$Q$ 为已知格。

**命题**：若 $u$ 在 $P'$ 中被钉死而在 $P$ 中未被 $\overline{C}$ 钉死，则 $P'$ 中每个钉死 $u$ 的线索集 $X$ 都满足 $X\cap V\ne\varnothing$。

**证明**：设 $X\subseteq\overline{C}$ 在 $P'$ 中钉死 $u$。由于 $u$ 在 $P$ 中未被钉死，存在两个满足 $\overline{C}$ 的布局 $x,x'$ 使 $x_u\ne x'_u$。二者都在 $V$ 上为安全、在 $Q$ 上为雷，因为这些格被 $\overline{C}$ 钉死。所以二者都是 $P'$ 中满足 $(X,Q)$ 的布局，与 $X$ 钉死 $u$ 矛盾。∎

测试在随机小盘上取 300 个开格后新被钉死的格，逐一确认每个钉死集都含 $V$ 中的线索。

### 定理 34（同轮顺序无关的线索数下界）

设一轮开始时被 $\overline{C}$ 钉死的格集为 $T$，引擎在本轮按某种顺序逐步证明 $T$ 中的格，证明 $u$ 的那一步以本轮此前已证明的格集 $K$ 为已知格，所用线索集为 $X$。令
$$\nu(u)=\mu_{T\setminus\{u\}}(u)。$$

**命题**：(i) 无论本轮的证明顺序如何，都有 $\lvert X\rvert\ge\mu_K(u)\ge\nu(u)$。(ii) $\nu(u)\le\mu(u)$。(iii) 若引擎每步都取已知格下的最少线索，则证明 $u$ 的那一步恰用 $\mu_K(u)$ 条线索，且 $\nu(u)\le\mu_K(u)\le\mu(u)$。

**证明**：$X$ 在 $K$ 下钉死 $u$，故 $\lvert X\rvert\ge\mu_K(u)$。$K$ 中的格都在本轮被证明，属于 $T$，且不含 $u$，故 $K\subseteq T\setminus\{u\}$。已知格增加只会去掉满足条件的布局，所以 $K\subseteq K'$ 时 $\mu_{K'}(u)\le\mu_K(u)$（与定理 32 的证明相同）。取 $K'=T\setminus\{u\}$ 得 (i)；取 $K=\varnothing$、$K'=T\setminus\{u\}$ 得 (ii)。(iii) 由 (i) 与定理 32 得到。∎

**含义**：$\nu(u)$ 只依赖本轮开始时的公开状态，可在生成时计算，与引擎的证明顺序无关。一轮的峰值线索数至少为 $\max_{u\in T}\nu(u)$；只要本轮存在 $\nu(u)\ge3$ 的格，本轮至少有一步多线索推理。$\mu(u)$ 是引擎取最少线索时的上界；$\nu(u)<\mu(u)$ 时，实际线索数取决于顺序。`test/junction-theory/` 在随机小盘上用引擎回放第一轮，对 400 个被证明的格检验 (i)、(ii)，其中 251 个格 $\nu(u)<\mu(u)$，说明同轮顺序对线索数的影响很常见，而 $\nu$ 是生成器可依赖的保证。

### 定理 35（同轮瓶颈值与贪心顺序）

沿用定理 34 的记号。本轮的一个证明顺序是 $T$ 的一个排列 $u_1,\dots,u_m$，记 $K_i=\{u_1,\dots,u_{i-1}\}$，其峰值为 $\max_i\mu_{K_i}(u_i)$。令 $b^*$ 为全部顺序的峰值的最小值。

**命题**：

1. **贪心最优**：每步在剩余格中取 $\mu_K(u)$ 最小者，所得顺序的峰值等于 $b^*$。
2. **引擎下界**：引擎完成本轮时（本轮目标全部证明并统一开格），本轮所用线索数的最大值不小于 $b^*$。
3. $\max_{u\in T}\nu(u)\le b^*\le\max_{u\in T}\mu(u)$。

**证明**：由定理 32 的论证，$K\subseteq K'$ 时 $\mu_{K'}(u)\le\mu_K(u)$。

1. 取峰值为 $b^*$ 的顺序 $u_1,\dots,u_m$。设贪心处于状态 $K$，令 $j$ 为最小的使 $u_j\notin K$ 的下标，则 $K_j\subseteq K$，故 $\mu_K(u_j)\le\mu_{K_j}(u_j)\le b^*$。贪心所取格的 $\mu_K$ 不大于 $\mu_K(u_j)$，所以每一步都不超过 $b^*$。
2. 引擎的步骤给出 $T$ 的一个证明顺序（同一步证明多个格时按任意次序展开，它们共用同一个线索集 $X$），由定理 34(i)，第 $i$ 个格对应的线索数不小于 $\mu_{K_i}(u_i)$，最大值不小于该顺序的峰值，从而不小于 $b^*$。
3. 每个顺序中 $u$ 对应的 $K\subseteq T\setminus\{u\}$，故 $\mu_K(u)\ge\nu(u)$，峰值不小于 $\max\nu$。按任意顺序，峰值不超过 $\max\mu_{\varnothing}(u)=\max\mu(u)$。∎

**含义**：$b^*$ 是「本轮无论怎样证明都避不开的最大线索数」，比 $\max\nu$ 更紧，且由贪心在 $\lvert T\rvert$ 步内求出（每步需要计算剩余格的 $\mu_K$）。要求单轮峰值时，应以 $b^*$ 为准。`test/junction-theory/` 在 300 个随机小盘上，用记忆化搜索求精确的 $b^*$，确认贪心值都等于它，$b^*>\max\nu$ 的局面逾 20 个；引擎完成第一轮的逾 250 个局面中，峰值都不小于 $b^*$。研究阶段在 600 个局面上比较，引擎完成第一轮时峰值都恰等于 $b^*$。

### 定理 36（阈值闭包）

沿用定理 35 的记号。对整数 $b\ge0$，从 $K=\varnothing$ 出发，反复把任一满足 $\mu_K(u)\le b$ 的 $u\in T\setminus K$ 加入 $K$，直到不能再加，所得集合记为 $\operatorname{cl}(b)$。

**命题**：(i) $\operatorname{cl}(b)$ 与加入的次序无关。(ii) $b^*=\min\{b:\operatorname{cl}(b)=T\}$。(iii) $b\le b'$ 时 $\operatorname{cl}(b)\subseteq\operatorname{cl}(b')$。

**证明**：由定理 32 的论证，$K\subseteq K'$ 时 $\mu_{K'}(u)\le\mu_K(u)$，所以一个格一旦满足 $\mu_K(u)\le b$，此后 $K$ 增大时它始终满足。(i) 设两种次序得到 $K_1$、$K_2$，按第一种次序依次加入的格 $u_1,u_2,\dots$，用归纳法：若 $u_1,\dots,u_{j-1}\in K_2$，则 $\mu_{K_2}(u_j)\le\mu_{\{u_1,\dots,u_{j-1}\}}(u_j)\le b$，由 $K_2$ 的极大性 $u_j\in K_2$。故 $K_1\subseteq K_2$，对称得相等。(ii) 若 $\operatorname{cl}(b)=T$，加入次序是峰值不超过 $b$ 的证明顺序，故 $b^*\le b$。反之取峰值为 $b^*$ 的顺序，按它依次加入每一步都满足条件，故 $\operatorname{cl}(b^*)=T$。(iii) 由 (i)，$\operatorname{cl}(b)$ 可以作为求 $\operatorname{cl}(b')$ 的起点。∎

**含义**：$b^*$ 可以按阈值逐级求得：$b=1,2,\dots$ 时，由 (iii) 每一级都从上一级的闭包继续，不必回退；每个格的 $\mu_K$ 只在 $K$ 增大后才可能变小，所以只需重算刚失去资格的格。整个过程至多 $\lvert T\rvert$ 次加入。与定理 35 的贪心相比，闭包不要求每步找出最小的 $\mu_K$，只需判断 $\mu_K(u)\le b$，后者是一个「是否存在大小不超过 $b$ 的钉死集」的判定问题，可在搜索到大小 $b$ 时提前停止。

### 定理 37（重算的局部性）

以线索与未开格为节点，线索与其邻域中的未开格之间连边，得到二部图；它的连通分量称为局面的分量。

**命题**：设 $u$、$v$ 属于不同的分量。不计总雷数时，对任意 $K$，$\mu_{K\cup\{u\},C}(v)=\mu_{K,C}(v)$。

**证明**：每条线索的条件只涉及它所在分量的格。设 $X\subseteq C$，$X_v$ 为 $X$ 中与 $v$ 同分量的线索。满足 $(X,K)$ 的布局在 $v$ 所在分量上的取值，恰为满足 $(X_v,K\cap V_v)$ 的取值（$V_v$ 为该分量的格），与其他分量的取值互不约束。所以「$X$ 在 $K$ 下钉死 $v$」等价于「$X_v$ 在 $K\cap V_v$ 下钉死 $v$」，与 $u$ 是否属于 $K$ 无关；最小值在 $X=X_v$ 时取得。∎

**计入总雷数时不成立**：总雷数把各分量耦合在一起。随机小盘上 3696 次跨分量检验中出现 10 次 $\mu_{K\cup\{u\}}(v)<\mu_K(v)$，例如 $\mu$ 由 3 降为 2：$u$ 成为已知格后，其余分量的雷数之和的取值范围缩小，总雷数与 $v$ 所在分量的线索合用便能更早钉死 $v$。

**含义**：引擎每证明一个格，不计总雷数的 $\mu_{K,C}$ 只需在该格所在分量内重算；只有借助总雷数的推导需要全局重算。由定理 14，外部区域既非空也非满时总雷数不降低最少线索数，此时全部重算都可限制在分量内。

`test/junction-theory/` 在 300 个随机小盘上，对每个 $b\le b^*+1$ 用两种随机次序求阈值闭包，确认二者相同，且 $\operatorname{cl}(b)=T$ 当且仅当 $b\ge b^*$（共 971 次）；并做 205 次跨分量检验，确认不计总雷数时 $\mu_{K,C}$ 不变。

### 6.1 引擎推导技巧的分层

引擎 `engine/inference.js` 的 `analyze` 先用 `classifyRows` 按区域传递精确求出全部被钉死的格，再按以下顺序寻找推导（`engine/proof-techniques.js`）：`elementary`（单条线索计数、两条线索作差）、`overlapProof`（环或分支上的 $\pm1$ 交替加减）、`weightedProof`（逐对相加 $\pm1$ 倍的条件，并以 Chvátal–Gomory 取整生成割）、`resolution`（把条件展开为子句后做归结），计入总雷数时另有 `totalProof`。最少线索数由 `minimumProof` 先求定理 8 的 $W(u)$、再在预算内做命中集搜索得到。各技巧产生的推导步骤带有 `kind` 与松弛量 `slack`。

### 定理 38（技巧与推导层次的对应）

**命题**：设引擎某步以线索集 $X$、已知格集 $K$ 推出格 $u$。

1. 若该步为计数（`count`）、作差（`difference`）或松弛为 $0$ 的线性推导（`linear`，`slack` $=0$），则 $X$ 在 $K$ 下线性钉死 $u$（定理 22），即存在支撑含于 $X$ 的实数证书。
2. 因此，若 $u$ 属于定理 22 的第 3 层（整数推导，$X$ 不线性钉死 $u$），证明它的那一步只能是松弛为正的线性推导、取整割（`cut`）或归结（`resolution`）。

**证明**：1. 计数：单条线索 $t$ 满足 $n_t=0$ 或 $n_t=\lvert N(t)\cap U\rvert$，取 $\varepsilon_t=-1$ 或 $+1$ 即为证书。作差：两条线索 $a,b$ 的公共部分 $I$ 的雷数下界 $\max(0,n_a-\lvert A\rvert,n_b-\lvert B\rvert)$ 与上界 $\min(\lvert I\rvert,n_a,n_b)$ 都只用到条件与容量盒的线性推论，所以由它们推出的结论在实多面体 $P_X$ 上同样成立，即 $c_Q$ 在 $P_X$ 上恒为边界值。零松弛线性推导：加权和 $\sum\varepsilon_tn_t$ 等于其系数在容量盒上的最小值，这正是证书的定义（§5.4）。由定理 22(i)，三者都给出线性钉死。2. 是 1 的逆否。∎

**松弛为正的推导为何需要整数性**：设加权和比最小值多出 $\sigma>0$。引擎把系数绝对值大于 $\sigma$ 的格判为钉死：若这样的格偏离边界，代价至少为其系数绝对值，超过 $\sigma$。在实数意义下，该格可以只偏离 $\sigma/\lvert c\rvert<1$，代价恰为 $\sigma$，并不违反条件；只有「格取 $0$ 或 $1$」才排除这种部分偏离。取整割与归结的取整步骤同样依赖整数性。

`test/junction-theory/` 在随机 $4\times5$ 小盘上用引擎回放第一轮，对一万余个推导步骤求本步线索集上的证书规划：计数、作差与零松弛线性推导全部可行；不可行的步骤（即整数推导层）逾 20 个，全部来自松弛为正的线性推导或取整割。研究阶段的统计为：计数 12156 步、作差 2953 步、零松弛线性 736 步，全部线性钉死；松弛为正的线性推导 71 步全部属于整数推导层；取整割 18 步中 9 步属于整数推导层。

### 6.2 对求解器的要求

定理 34、35 给出引擎回放中每轮峰值的精确下界 $b^*$，由此可以检验求解器本身：

1. **最少线索证明的完整性**（另见定理 38）：研究阶段的 600 个随机 $4\times5$ 局面中，引擎有 2 个局面未能完成第一轮：一个返回 `minimum-unavailable`（某一步的最少线索证明超出预算），一个在第 0 步返回 `batch-unavailable`。两者都是可解的局面，问题在求解器而不在局面。扩大到 1500 个局面后另发现一个局面在一轮中途返回 `stuck`。三者的原因相同：目标格属于定理 38 的整数推导层，现有技巧在给定线索集上写不出线性推导。具体地，496 与 906 的推导需要某条线索取系数 $2$ 并同时用到总雷数，例如 496 中 $C1+A2+B3-2\,C3-t_0$ 给出 $3\,x_{D4}\le2$，取整得 $x_{D4}=0$；而 `totalProof` 原先只取 $\pm1$ 权重。889 需先对中间区域 $B3+B4$ 取整，同一批中的格无法在一步内写出。现已修复：`totalProof` 的权重扩展到 $\pm2$，在指定目标且线索不超过 6 条时逐一检查全部权重组合；`verify` 批量确认时，写不出技巧证明的格留给后续步骤，不再使整批作废；若技巧仍找不到推导，以分情况穷举（`kind` 为 `enumeration`）作为兜底。在 1500 个局面中，兜底一次也未触发。这两项只用于窄边界局面；宽边界局面（`isWideFrontier`）保持原有的整批确认，失败后由 `playableHint` 与 `verifyPlayable` 改走精确分类，否则大幅草稿的首轮会被拆成多步。修复后 1500 个局面中完成数由 1090 增至 1093，其余 407 个卡住的局面在卡住时都确实没有可确定的格（`test/junction-theory/` 在前 600 个局面上检验）。对全幺模结构，定理 21 的证书规划给出精确的最少线索数与一个 $\pm1$ 推导，可替代按预算截断的命中集搜索；对一般结构，定理 23、24、26 给出可组合的精确计数，推论 23.1 与规划解给出上下界。
2. **峰值的正确性**：引擎每步取已知格下的最少线索时，本轮峰值不小于 $b^*$（定理 35）。研究样本中引擎完成的轮峰值都等于 $b^*$，与贪心最优一致；求解器升级后，可把「轮峰值等于 $b^*$」作为回归检验。
3. **难度统计的口径**：生成器与求解器应对同一个量负责：峰值线索数用 $b^*$，普通档的多线索推理回合按定理 34 统计 $\nu(u)\ge3$ 的格，二者都与证明顺序无关。

### 6.3 单调代价与难度

难度评估（`docs/difficulty-model.md`）给每步推导一个代价，再按轮取瓶颈。下面两条保证按轮的代价与引擎的证明顺序无关。

记推导 $(X,K,u)$ 的代价为二元组 $\operatorname{cost}(X;K)=(L,\ \lvert X\rvert+\beta S+\gamma G)$，按字典序比较，其中 $L\in\{0,1,2\}$ 为 $X$ 在 $K$ 下钉死 $u$ 的最低推导层次（定理 22），$S$ 为 $X$ 中至少 3 条共同覆盖、且不在 $K$ 中的未知格按覆盖者分组的组数，$G$ 表示不计总雷数时 $X$ 是否钉不死 $u$；$\beta,\gamma\ge0$。令 $c_K(u)=\min\{\operatorname{cost}(X;K):X\text{ 在 }K\text{ 下钉死 }u\}$。

### 定理 48（代价单调）

**命题**：$K\subseteq K'$ 时，$c_{K'}(u)\le c_K(u)$。

**证明**：取在 $K$ 下钉死 $u$、代价为 $c_K(u)$ 的 $X$。满足 $(X,K')$ 的布局是满足 $(X,K)$ 的布局的子集，所以 $X$ 在 $K'$ 下仍钉死 $u$。逐项比较（每个分量都不增，则二元组按字典序不增）：$\lvert X\rvert$ 不变；$K$ 下的 $\pm1$ 证书或实数证书在 $K'$ 下仍然成立（已知格只缩小可行集与实多面体），故 $L$ 不增；不计总雷数就能钉死时，在 $K'$ 下仍然如此，故 $G$ 不增；$S$ 只统计 $K$ 以外的格，故 $S$ 不增。于是 $\operatorname{cost}(X;K')\le\operatorname{cost}(X;K)$，取最小值即得。∎

只看第二个分量且 $\beta=\gamma=0$ 时即定理 32 的 $\mu_{K'}(u)\le\mu_K(u)$。

### 定理 49（单调代价下的瓶颈与闭包）

把定理 35、36 中的 $\mu_K$ 换成 $c_K$，记相应的轮瓶颈代价为 $b^*_c$、阈值闭包为 $\operatorname{cl}_c(b)$。

**命题**：(i) 每步取剩余格中 $c_K$ 最小者的贪心顺序，峰值等于 $b^*_c$；(ii) 引擎完成本轮时，本轮各步代价的最大值不小于 $b^*_c$；(iii) $\operatorname{cl}_c(b)$ 与加入次序无关，且 $b^*_c=\min\{b:\operatorname{cl}_c(b)=T\}$。

**证明**：定理 35、36 的证明只用到「$K\subseteq K'$ 时 $\mu_{K'}(u)\le\mu_K(u)$」与「引擎证明 $u$ 的一步不小于 $\mu_K(u)$」。前者由定理 48 换成 $c$ 后成立；后者对代价同样成立，因为引擎该步的线索集 $X$ 在 $K$ 下钉死 $u$，其代价不小于 $c_K(u)$。其余论证逐字相同。∎

**含义**：$b^*_c$ 由本轮开始时的公开状态决定，作为轮代价。实现中轮代价取引擎本轮最贵一步的代价，由 (ii) 它是 $b^*_c$ 的上界；引擎每步取已知格下的最少线索，研究样本中线索数部分的峰值都等于 $b^*$（定理 35），所以二者在 $\beta=\gamma=0$、层次相同时一致。

## 7 几何可实现性

把一个抽象结构（线索集、区域、拥有关系、容量）放到棋盘上，是生成器的最后一步。本节给出可实现的必要条件。

### 定理 39（可实现结构的必要条件）

设公开状态中每个格要么是线索、要么是未开格（没有已确认的雷）。

**命题**：

1. **邻域守恒**：每条线索 $t$ 满足 $\lvert N(t)\rvert=\lvert N(t)\cap C\rvert+\sum_{R\ni t}\lvert R\rvert$，其中 $\lvert N(t)\rvert$ 为 $t$ 在棋盘内的邻格数（内部格为 8，边上为 5，角上为 3）。
2. **拥有者间距**：每个非外部区域 $R_S$ 的拥有者两两距离不超过 2。
3. **摆法与容量**：每个 $S$（$\lvert S\rvert\ge1$）在平移与 $D_4$ 下属于定理 1 的 47 类之一，且 $\lvert R_S\rvert$ 不超过 $\operatorname{Common}(S)$ 中位于棋盘内的格数。

**证明**：1. $N(t)$ 中每格要么是线索，要么是未开格；未开格 $u$ 属于唯一的区域 $R_{\operatorname{own}(u)}$，且 $t\in\operatorname{own}(u)$。2. 拥有者都与区域中任一格相邻，由三角不等式两两距离不超过 2。3. 由定理 1 与定理 3，容量上界中的格还须在棋盘内。∎

这三条只是必要条件。例如条件 1 对一条内部线索要求相邻线索数与所拥有区域的容量之和恰为 8；生成器选定抽象结构后，若某条线索无法满足它，可直接舍弃该结构而不必尝试放置。充分条件需要在棋盘上构造一个保持所有拥有关系的单射，属于构造问题，见 §9 问题 1。`test/junction-theory/` 在 2000 个随机线索集上检验了三条条件，共计一万余个区域。

### 定理 40（部分放置的剪枝条件）

给定抽象结构 $(k,\{(S,\lvert R_S\rvert)\})$，其共有图以线索为节点，同属某个区域的两条线索之间连边。设已放置线索集 $P$，未放置的线索集为 $P^c$。

**命题**：若部分放置能扩展为实现该结构的放置，则对每个未被占用的格 $c$，下列两者之一成立：(a) 格 $c$ 当前的拥有者集合（$P$ 中与 $c$ 相邻的线索）含于某个目标区域的拥有者集合；(b) 存在 $t\in P^c$，使 $c$ 与 $t$ 在共有图中所有已放置的邻居的距离都不超过 2。

**证明**：扩展完成后，$c$ 或者是某条线索 $t\in P^c$ 的位置，或者是未开格。若为未开格，其最终拥有者集合包含当前拥有者集合，且必须等于某个目标区域的拥有者集合，故 (a) 成立。若为 $t$ 的位置，由定理 39.2，$t$ 与其共有图邻居的距离都不超过 2，故 (b) 成立。∎

### 定理 41（逐条放置的完备性）

设共有图连通。按共有图的广度优先顺序放置线索：第一条取任意格（或指定格），之后每条线索只在其父节点 2 格以内、且与全部已放置的共有图邻居距离都不超过 2 的空格中取位；每步按定理 40 剪枝；全部放置后，检查导出的区域结构是否与目标逐项相同。

**命题**：该过程恰好枚举出全部实现目标结构的放置。指定第一条线索的位置时，候选总数不超过 $24^{k-1}$。

**证明**：过程最后逐项检查，输出的都是实现目标的放置。反之，任一实现目标的放置中，每条线索与其父节点同属某个区域，由定理 39.2 二者距离不超过 2，与其他已放置的共有图邻居同理；由定理 40，该放置的每个前缀都不会被剪枝。所以它在枚举中出现。距离不超过 2 的格至多 $5^2-1=24$ 个，故第 $i\ge2$ 条线索至多 24 个候选。∎

**含义**：几何实现可以按零件逐个放置：选定根线索的位置后，每条后续线索只有至多 24 个候选，按共有图的边逐步收紧。平移只改变根的位置，所以对一个结构只需尝试根的 $w\times h$ 个位置；对 47 种摆法组成的零件，候选数还受摆法限制，远小于 24。实现为 `scripts/junction-place.cjs` 的 `placements`；`test/junction-theory/` 在 $4\times4$ 棋盘上对 40 个随机结构比较逐条放置与穷举全部单射的结果，二者给出相同的放置集合。

共有图不连通时，各连通分量可分别放置，但分量之间不能共享区域，其位置还须使分量间的格不产生新的拥有关系；这是对每对分量的距离约束（大于 2），可在放置后检查。

### 定理 42（邻域容量守恒剪枝）

记 $\operatorname{need}(a)=\sum_{R\ni a}\lvert R\rvert$，$\operatorname{pair}(a,b)=\sum_{R\ni a,b}\lvert R\rvert$。设部分放置已放置 $P$，尚余 $r$ 条线索未放置，$F$ 为未被占用的格。

**命题**：若该部分放置能扩展为实现目标结构的放置，则对每对 $a,b\in P$（$a\ne b$），
$$0\le\lvert N(a)\cap F\rvert-\operatorname{need}(a)\le r,\qquad 0\le\lvert N(a)\cap N(b)\cap F\rvert-\operatorname{pair}(a,b)\le r。$$

**证明**：扩展完成后，$N(a)\cap F$ 中的每个格要么成为某条未放置线索的位置，要么成为未开格。成为未开格的那些恰是 $a$ 拥有的格，共 $\operatorname{need}(a)$ 个（定理 39.1）；成为线索位置的至多 $r$ 个，因为每条线索只占一格。所以差值是 $N(a)\cap F$ 中将来放置的线索数，在 $0$ 与 $r$ 之间。同理，$N(a)\cap N(b)\cap F$ 中成为未开格的那些恰是同时被 $a$、$b$ 拥有的格，共 $\operatorname{pair}(a,b)$ 个。∎

**实测效果**（`scripts/junction-place.cjs` 在定理 40 之外加入定理 42 的剪枝，固定根线索的位置，随机生成可实现的连通结构）：

| 棋盘 | 线索数 | 剪枝前平均搜索节点 | 剪枝后平均 | 剪枝后最大 |
|---|---:|---:|---:|---:|
| $7\times7$ | 5 | 6694 | 21 | 45 |
| $7\times7$ | 6 | 45951 | 62 | 236 |
| $7\times7$ | 7 | 287926 | 113 | 415 |
| $9\times9$ | 8～10 | — | 1271～12154 | 72767 |
| $10\times10$ | 11～13 | — | 18103～65467 | 165933 |

剪枝前的放置在 $8\times8$、8 条线索时已无法在 10 分钟内跑完 30 个结构。剪枝后两种方法找到的放置集合相同（定理 41 的测试在加入剪枝后仍通过），$10\times10$、13 条线索的结构平均约 1.4 秒。规模仍随线索数指数增长，所以生成器应按零件分段放置：每个零件的线索数至多 8，零件之间只通过少量边界区域相接，每段的搜索都落在上表前三行的量级。

### 7.1 缓存与重算

### 定理 43（远离棋盘边的放置可平移复用）

称放置 $P$ 为内部放置，若每条线索与棋盘边的距离至少为 2，即其坐标满足 $2\le x\le w-3$、$2\le y\le h-3$。

**命题**：设 $P$ 是内部放置，$g\in\mathbb{Z}^2$ 使 $P+g$ 也是内部放置。则 $P$ 与 $P+g$ 导出相同的区域结构。因此，以根位置 $r$ 求得的内部放置集合，平移 $g$ 后恰为以 $r+g$ 为根的内部放置集合（二者都只保留内部放置）。

**证明**：内部放置中每条线索的八邻域都在棋盘内，且与棋盘边的距离至少为 1，所以被线索覆盖的格都在棋盘内，各线索的邻格数都为 8。平移保持相邻关系，把 $P$ 的每个被覆盖格 $c$ 映为 $c+g$，并保持 $\operatorname{own}$；未被覆盖的格不属于任何非外部区域。所以两种放置的区域及其容量逐项相同。由定理 41，两个根位置下枚举到的放置都是全部实现该结构的放置，限制到内部放置后彼此为平移像。∎

**含义**：对一个抽象结构，只需在一个足够大的棋盘中央求一次相对放置；对每个根位置，内部放置直接由平移得到，不必重新搜索。只有靠近棋盘边的放置需要单独搜索，那时边上线索的邻格数为 5 或 3，邻域守恒（定理 39.1）会改变可行性。`test/junction-theory/` 在 $10\times10$ 棋盘上对 40 个随机结构，比较两个相邻根位置的内部放置集合，确认二者恰为平移像。

### 定理 44（计入总雷数的分量摘要）

沿用定理 37 的分量。设已知格集 $K$ 只含被线索覆盖的格，外部区域格数为 $O$。对分量 $g$，记 $V_g$ 为其格集、$C_g$ 为其线索集；对 $X_g\subseteq C_g$ 令
$$H_g(X_g)=\Bigl\{\textstyle\sum_{u\in V_g}x_u:\ x\in\{0,1\}^{V_g}\text{ 满足 }X_g,\ x|_{K\cap V_g}=x^*|_{K\cap V_g}\Bigr\}。$$
设 $v\in V_a$ 被 $(\overline{C},K)$ 钉死；$H^{\mathrm{flip}}_a(X_a)$ 按同样方式定义，但只取 $x_v\ne x^*_v$ 的取值。对线索集 $X=\bigcup_gX_g$（$X_g=X\cap C_g$）：

**命题**：

1. $X$ 在 $K$ 下钉死 $v$，当且仅当 $H^{\mathrm{flip}}_a(X_a)=\varnothing$。
2. $X\cup\{t_0\}$ 在 $K$ 下钉死 $v$，当且仅当不存在 $y\in H^{\mathrm{flip}}_a(X_a)$ 与 $z_g\in H_g(X_g)$（$g\ne a$），使
   $$0\le M-y-\textstyle\sum_{g\ne a}z_g\le O。$$
3. 因此 $\mu_K(v)$ 等于以下两者的较小者：使 $H^{\mathrm{flip}}_a(X_a)=\varnothing$ 的最小 $\lvert X_a\rvert$；满足第 2 条的最小 $\lvert X\rvert+1$。

**证明**：不同分量的格互不相交，每条线索的条件只涉及本分量的格，外部区域的格不受任何线索约束且不在 $K$ 中。1. 不含 $t_0$ 时，其余分量与外部区域都可取真实值，翻转 $v$ 的布局存在当且仅当 $V_a$ 上存在满足 $X_a$、与 $K$ 一致且翻转 $v$ 的取值。2. 含 $t_0$ 时，翻转 $v$ 的布局由各分量的取值与外部雷数 $e$ 拼成，各分量独立满足各自的条件，$t_0$ 只要求 $y+\sum_{g\ne a}z_g+e=M$，$e$ 可在 $0$ 到 $O$ 间任取。3. 钉死集或不含 $t_0$，或含 $t_0$。∎

**推论 44.1（局部重算）**：引擎证明格 $u\in V_b$ 后，只有分量 $b$ 的摘要 $\{(\lvert X_b\rvert,H_b(X_b))\}$ 改变。其余分量的摘要可以缓存，重算 $\mu_K(v)$ 只需重新求 $H_b$，再做一次第 2 条的合成。合成时，各分量的摘要可按定理 29 的方式压缩为帕累托列表：$(m,H)$ 被 $(m',H')$ 支配当且仅当 $m'\le m$ 且 $H'\subseteq H$，因为 $H$ 越小，第 2 条越容易成立。$H_g$ 是 $\{0,\dots,\lvert V_g\rvert\}$ 的子集，合成的代价对分量数是线性的，对各分量的帕累托列表长度是乘积的。

这推广了定理 37：不计总雷数时第 2 条不出现，$\mu_K(v)$ 只依赖分量 $a$。计入总雷数时，其余分量的影响全部经由它们的雷数和集合 $H_g$ 传递。

`test/junction-theory/` 在随机 $6\times3$ 棋盘上，对 2000 余个被 $(\overline{C},K)$ 钉死的格（其中 450 余个所在局面有至少两个分量、60 余个只有借助总雷数才取到最少线索数），比较按本定理合成的 $\mu_K(v)$ 与逐格穷举，结果一致。

### 7.2 链式分段放置

**设定**：把线索划分为段 $G_1,\dots,G_m$，只有相邻两段可以共有区域（即每个非外部区域的拥有者都含于某个 $G_j\cup G_{j+1}$）。为每段指定槽 $\Sigma_j$，即该段线索允许占用的格集合，要求各槽两两不交，且 $\lvert i-j\rvert\ge2$ 时 $d(\Sigma_i,\Sigma_j)\ge3$，其中 $d$ 为两个格集之间的最小距离。称满足这些条件的放置为槽位分离的链式放置。

### 定理 45（分段检验的局部性）

记 $\mathcal{R}_j$ 为目标结构中拥有者与 $G_j$ 相交的区域及其容量。对一个放置，记 $\mathcal{R}_j(P_{j-1},P_j,P_{j+1})$ 为：取与 $G_j$ 中某条线索相邻的全部未开格，按它们在 $G_{j-1}\cup G_j\cup G_{j+1}$ 中的拥有者分组得到的区域及其格数（$j=1$ 或 $j=m$ 时缺省相应的段）。

**命题**：槽位分离的链式放置实现目标结构，当且仅当对每个 $j$，$\mathcal{R}_j(P_{j-1},P_j,P_{j+1})=\mathcal{R}_j$。

**证明**：设格 $c$ 与 $G_j$ 中某线索相邻，则 $d(c,\Sigma_j)\le1$。若 $c$ 还与 $G_i$ 中某线索相邻，则 $d(\Sigma_i,\Sigma_j)\le2$，由槽位分离 $\lvert i-j\rvert\le1$。所以与 $G_j$ 相邻的格，其全部拥有者都在 $G_{j-1}\cup G_j\cup G_{j+1}$ 中，$\mathcal{R}_j(P_{j-1},P_j,P_{j+1})$ 恰是实际导出结构中拥有者与 $G_j$ 相交的那些区域。每个非外部区域的拥有者至少与一个段相交，所以实际导出结构与目标逐项相同，当且仅当对每个 $j$，二者在「拥有者与 $G_j$ 相交」的部分相同。∎

### 定理 46（无回溯的计数与均匀抽样）

设第 $j$ 段的候选放置集合为 $\mathcal{P}_j$（段内互为共有者的线索相距不超过 2，由定理 39.2 只需枚举这些），$c=\max_j\lvert\mathcal{P}_j\rvert$。

**命题**：(i) 全部槽位分离的链式放置中实现目标结构者的个数 $N$，可由对状态 $(P_{j-1},P_j)$ 的动态规划精确求出，需做至多 $m\,c^3$ 次定理 45 的局部检验。(ii) 自后向前，每步按前缀计数加权抽取前一段的放置，得到的放置在这 $N$ 个合法放置上均匀分布。(iii) 因此「是否存在合法放置」等价于 $N>0$，不需要回溯；$N=0$ 时在 $m\,c^3$ 次检验后即可判定。

**证明**：由定理 45，合法性是对相邻三段的局部条件 $\phi_j(P_{j-1},P_j,P_{j+1})$ 的合取。令 $f_j(P_{j-1},P_j)$ 为满足 $\phi_1,\dots,\phi_{j-1}$ 的前 $j$ 段放置数，则
$$f_{j+1}(P_j,P_{j+1})=\sum_{P_{j-1}}f_j(P_{j-1},P_j)\,[\phi_j(P_{j-1},P_j,P_{j+1})],\qquad N=\sum_{P_{m-1},P_m}f_m(P_{m-1},P_m)\,[\phi_m(P_{m-1},P_m)]。$$
每一层对 $(P_{j-1},P_j,P_{j+1})$ 求和，至多 $c^3$ 项，共 $m$ 层，得 (i)。(ii) 先按 $f_m[\phi_m]$ 抽取 $(P_{m-1},P_m)$；已选定 $(P_j,P_{j+1})$ 时按 $f_j(P_{j-1},P_j)[\phi_j]$ 抽取 $P_{j-1}$。由递推式，每个合法放置被抽到的概率是各步权重之比的乘积，逐项相消后为 $1/N$。(iii) 由 (i)、(ii) 立得。∎

**含义**：生成器只要把零件按链排列并给每个零件划定互相隔开的槽，分段放置就不再有回溯问题：逐段的局部检验即可精确判定可行性，还能在全部合法放置上均匀随机地抽取一个，满足「保持落点随机」的要求。代价对段数是线性的，对每段候选数是三次的；结合定理 42 的剪枝与定理 43 的平移复用，每段候选数取决于零件本身而与棋盘大小无关。

槽位分离的条件排除了零件在棋盘上交错放置的情形，这是用一部分放置的多样性换取无回溯的保证。不加这一条件时，与 $G_j$ 相邻的格可能被不相邻段的线索拥有，定理 45 不成立，分段放置仍可能需要回溯。

`scripts/junction-place.cjs` 的 `chainPlacements` 实现本定理。`test/junction-theory/` 在 $10\times3$ 棋盘上取三段各两条线索、三个按列划分的槽，对 6 个随机结构比较动态规划计数与整体穷举，二者相等；抽取的放置都实现目标结构并落在各自的槽内；对一个合法放置数在 2 到 12 之间的结构抽样 3000 次，每个合法放置的频数都在期望值的 0.6 到 1.4 倍之间。

### 7.3 交错放置与带宽

**设定**：沿用 §7.2 的分段与槽，但放宽槽位分离：给定整数 $r\ge1$，只要求各槽两两不交，且 $\lvert i-j\rvert\ge r+1$ 时 $d(\Sigma_i,\Sigma_j)\ge3$。称 $r$ 为该分段的带宽。$r=1$ 即 §7.2 的槽位分离；$r=m-1$ 时不再有任何约束。带宽 $r$ 允许相隔不超过 $r$ 段的零件在棋盘上交错，共有区域与相邻的格。

### 定理 47（带宽为 $r$ 的分段放置）

记 $\mathcal{R}_j(P_{j-r},\dots,P_{j+r})$ 为：取与 $G_j$ 中某条线索相邻的全部未开格，按它们在 $G_{j-r}\cup\dots\cup G_{j+r}$ 中的拥有者分组得到的区域及其格数（下标越界的段缺省）。设每段候选放置数不超过 $c$。

**命题**：

1. **局部性**：带宽为 $r$ 的放置实现目标结构，当且仅当对每个 $j$，$\mathcal{R}_j(P_{j-r},\dots,P_{j+r})=\mathcal{R}_j$。
2. **计数**：以最近 $2r$ 段的放置为状态做动态规划，可精确求出合法放置数 $N$，共需至多 $m\,c^{2r+1}$ 次局部检验。
3. **抽样**：自后向前按前缀计数加权抽取，得到合法放置上的均匀分布。

**证明**：1. 设格 $c$ 与 $G_j$ 中某线索相邻、又与 $G_i$ 中某线索相邻，则 $d(\Sigma_i,\Sigma_j)\le2$，由带宽条件 $\lvert i-j\rvert\le r$。其余同定理 45 的证明。

2. 由 1，合法性是局部条件 $\phi_j(P_{j-r},\dots,P_{j+r})$ 的合取。令 $f_j$ 为以第 $j-2r+1$ 到 $j$ 段的放置为自变量、满足全部「窗口已完整」的条件 $\phi_i$（$i\le j-r$）的前 $j+1$ 段放置数。加入第 $j+1$ 段时，新完整的窗口恰为 $\phi_{j+1-r}$，其自变量第 $j+1-2r$ 到 $j+1$ 段都在旧状态与新段之中：
$$f_{j+1}(P_{j-2r+2},\dots,P_{j+1})=\sum_{P_{j-2r+1}}f_j(P_{j-2r+1},\dots,P_j)\,[\phi_{j+1-r}(P_{j+1-2r},\dots,P_{j+1})]。$$
最后 $r$ 段的窗口在末尾统一检验。每层对 $2r+1$ 段的放置求和，至多 $c^{2r+1}$ 项，共 $m$ 层。

3. 与定理 46(ii) 相同：每一步的抽取权重为前缀计数乘以新完整窗口的检验，逐步相乘后对每个合法放置都等于 $1/N$。∎

**推论 47.1（竖条槽的带宽）**：若槽为依次排列、宽度都是 $\omega$ 列的竖条（或高度都是 $\omega$ 行的横条），则第 $i$、$j$ 两条的距离为 $(\lvert i-j\rvert-1)\omega+1$，带宽为 $r=\lceil2/\omega\rceil$：$\omega\ge2$ 时 $r=1$，即定理 46 适用；$\omega=1$ 时 $r=2$。

**证明**：两条之间相隔 $\lvert i-j\rvert-1$ 条，每条宽 $\omega$，故最近两列相距 $(\lvert i-j\rvert-1)\omega+1$。它不小于 $3$，当且仅当 $\lvert i-j\rvert\ge1+2/\omega$，即 $\lvert i-j\rvert\ge r+1$。∎

**含义**：交错放置的代价由带宽决定，指数为 $2r+1$。带宽是生成器可以自由选择的参数：取 $r=1$ 得到最便宜的链式放置；增大 $r$ 允许更多零件交错、得到更多样的放置，代价按 $c^{2r+1}$ 增长。带宽不能取得比实际交错程度小：若相隔 $r+1$ 段的槽距离小于 3，局部检验会漏掉跨段的共有关系，计数会出错。

`scripts/junction-place.cjs` 的 `chainPlacements` 以 `radius` 参数实现本定理，`radius=1` 即定理 46。`test/junction-theory/` 在 $6\times4$（每段一条线索）与 $4\times4$（每段两条线索）棋盘上取宽 1 列的竖条槽，按推论 47.1 取 $r=2$，对 12 个随机结构比较动态规划计数与整体穷举，二者相等，抽取的放置都实现目标结构，抽样频数在期望值的 0.6 到 1.4 倍之间；同时确认取 $r=1$ 时至少有一个结构的计数出错。

## 8 拼接规则

以上定理给出以下构造规则；每条规则后注明依据。

1. **零件的选择**（定理 1、3、16）。零件取自 47 种摆法；$k\ge5$ 的集合区域容量为 1。长推理可由二部结构和全幺模零件实现，其推导为 $\pm1$ 加减。需要复杂推导的零件只能取自 22 种非全幺模摆法；要使复杂推导的目标落在 $k$ 集合区域，只能取自 §5 表中的 11 种摆法。
2. **二部部分的精确控制**（定理 10、13）。要使格 $u$ 恰好需要 $m$ 条线索（不计总雷数），在二部结构中构造节点集 $\mathcal{A}\ni r$，$\lvert\mathcal{A}\rvert=m$，$\infty\notin\mathcal{A}$，使 $\mathcal{A}$ 内部的残量图从 $r$ 可达 $\mathcal{A}$ 的每个节点，并使每条跨出 $\mathcal{A}$ 的边处于边界：尾在 $\mathcal{A}$ 的全满，头在 $\mathcal{A}$ 的全空；同时使 $\mathcal{B}$ 含 $\infty$ 或 $\lvert\mathcal{B}\rvert\ge m$。计入总雷数时，另须按定理 14 使外部区域既非空也非满，或按定理 13 计算 $\mu(u)$。含三集合以上区域而仍全幺模的部分，用定理 21 的证书规划精确计算 $\mu(u)$。
3. **零件的封口**（定理 15、31）。零件嵌入棋盘时，每条线索的局部见证只能改动不被零件外线索覆盖、且不属于已知格的区域。满足这一条件，零件给出的最少线索数恰为 $k$，与其余部分的拼接方式无关。计入总雷数时，按推论 20.1 保留一个雷数离边界至少 $D$ 的外部区域即可。
4. **多步推理用跨轮串联**（定理 32、33、34）。同轮串联只会减少后续步骤的线索数，且同轮顺序由引擎决定；跨轮串联保证后一轮的每个推导都用到前一轮揭开的数值。因此每轮放一个封闭零件，零件包含上一轮开出的格。同轮内需要保证的线索数，按定理 34 用 $\nu(u)$ 计算；本轮峰值按定理 35 用 $b^*$ 计算，可按定理 36 的阈值闭包与定理 37 的分量局部性高效求得，二者都不受引擎证明顺序影响。
5. **随机性的保留**（定理 2、46）。区域的雷数决定全部推理结论；区域内具体哪些格是雷可以均匀随机选取。揭开的数值依赖具体雷位，所以应先选定区域雷数，再在区域内随机落雷，最后检查下一轮零件所需的数值。零件的落点按定理 46 在全部合法的槽位分离放置中均匀抽取。
6. **五档难度**（`docs/difficulty-model.md`）。普通档追求各轮代价之和，按规则 4 串联多轮零件；网络档只用二部结构（§4），追求峰值线索数；密排档追求单步多集合数，按规则 2 在一轮内构造大的 $\mathcal{A}$；权解档与数推档按规则 1 选用推理层次为加权线性或整数推导的零件。
7. **难度的度量**（定理 21～25）。全幺模部分的最少线索数用证书规划精确计算。非全幺模部分优先用定理 24：在零件内部离线求 $\mu_S(u)$，嵌入时检查极小冲突集能否只改私有格实现；条件不满足时用推论 23.1 的下界与规划解支撑的上界夹逼。定理 22 的三个层次决定权解档与数推档的结构：目标在共同覆盖格时，只能得到加权线性推导；要求整数推导时，目标须放在共同覆盖格以外的区域，3 集合与 5 集合摆法提供的复杂零件都属于这一类。

## 9 尚未解决的问题

已解决：「全幺模结构中 $\pm1$ 系数」由定理 18 证明；「总雷数下多个零件同时保持总数」由定理 20 与推论 20.1 解决；「全幺模结构的最少线索数算法」由定理 21 解决；「一般结构中可组合的精确计数」由定理 24、26 解决；「总雷数下的合成」由定理 27 与推论 27.1 解决；「摘要的规模」由定理 28、29 与推论 29.1 解决；「计入总雷数的摘要」由定理 30 与推论 30.1 解决；「同轮顺序」由定理 34、35 解决；「几何可实现性」由定理 39～41 解决；「$\mu_K$ 的批量计算」由定理 36、37 解决；「放置代价」由定理 42、43 降低；「计入总雷数的局部重算」由定理 44 与推论 44.1 解决。

「分段放置的完备性」由定理 45、46 在槽位分离的链式结构上解决；「交错放置」由定理 47 推广到任意带宽 $r$，代价为 $m\,c^{2r+1}$。

至此，本文提出的问题都已解决。以下方向不影响生成器的正确性，可在实现后按需研究（第 3 条为难度评估提出的新问题）：

1. **一般结构下的精确最少线索数**：§5.7 的复杂度结果表明一般情形不存在多项式算法；定理 24～27 已给出可组合的精确计数，剩余工作是测量实际棋盘上交互结构的规模。
2. **同轮的精确线索数**：定理 34～36 已给出与顺序无关的下界与轮峰值；$\nu(u)<\mu(u)$ 时单步的精确值取决于引擎的选择顺序，若生成器只依赖 $\nu$ 与 $b^*$，则不需要研究。
3. **密排格点上的加权线性瓶颈**：线索全部位于间距 2 的格点时，一轮的瓶颈层次（定理 22、49）能否恰为加权线性？不限格点时可以（`docs/difficulty-model.md` §8 给出 6 个真实局面，线索相距 1 且有大量已知雷）。格点上约 4000 万个随机样本与约 290 个单步加权结构都没有出现。全幺模不能作为证明路线：3×3 完整格点的关联矩阵不是全幺模。
4. **加权线性核心的分类**：一轮瓶颈恰为加权线性、且不能再删线索的局面（核心）有多少种，是否有有限的生成规则？已知核心最少 7 条线索，证书都是一条线索权重 2、其余 ±1；按这个权重图样直接构造时几乎总另有 $\pm1$ 证书（`docs/difficulty-model.md` §8）。核心对加线索不封闭，「全部加权线性局面都由核心扩展而来」需要先找到保持层次的扩展规则。
