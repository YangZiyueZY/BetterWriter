---
title: Markdown 语法全量测试
date: 2026-12-17
tags: [markdown, mermaid, katex, mhchem, plantuml, pandoc, obsidian, test]
author: tester
---

> 说明：本文件用于回归测试 Markdown 渲染器对标题、列表、代码块、表格、Mermaid / PlantUML / D2 图表、数学公式、化学方程式（mhchem）、脚注、提示框、折叠面板、Pandoc / Obsidian / MDX 扩展等语法的支持情况。

# 一、标题

# H1 一级标题
## H2 二级标题
### H3 三级标题
#### H4 四级标题
##### H5 五级标题
###### H6 六级标题

## 闭合式 ATX 标题 ##

### 带自定义 ID 的标题 {#custom-id}

#### 带属性列表的标题 {.class1 .class2 key=value}

Setext 风格一级标题
==================

Setext 风格二级标题
------------------

## 目录导航

- [二、行内样式](#二行内样式)
- [三、列表](#三列表)
- [六、代码块](#六代码块)
- [十、数学公式](#十数学公式)
- [十一、化学方程式](#十一化学方程式)
- [十二、Mermaid 图表](#十二mermaid-图表)
- [十三、其他图表语法](#十三其他图表语法)

---

# 二、行内样式

**粗体**　*斜体*　***粗斜体***　~~删除线~~　==高亮==　`行内代码`

上标：X^2^　下标：H~2~O　下划线：<u>带下划线的文字</u>

HTML 标签：<mark>mark 高亮</mark>　<kbd>Ctrl</kbd> + <kbd>C</kbd>　<sub>sub</sub>　<sup>sup</sup>

Emoji： :rocket: :tada: :warning: :bulb: :white_check_mark: :sparkles:

转义字符：\*不是斜体\*　\_不是斜体\_　\# 不是标题　\`不是代码\`　\\ 反斜杠　\| 竖线　\- 连字符　\. 点

自动链接：<https://example.com>　<someone@example.com>

## 2.1 强调的边界规则

- 词内下划线不生效：foo_bar_baz
- 词内星号生效：foo*bar*baz
- 交错强调：*foo **bar** baz*
- 不成对：\* not emphasis \*

## 2.2 代码 span 进阶

单反引号：`code`　　双反引号（内容含反引号）：`` code with ` backtick ``　　带空格：`` ` ``

## 2.3 实体引用与字符引用

&copy; &reg; &trade; &nbsp; &amp; &lt; &gt; &quot; &#35; &#169; &#x22; &#x1F600;

## 2.4 换行

行尾两空格强制换行：  
这是新的一行（硬换行，两个空格）。

行尾反斜杠强制换行：\
这是新的一行（硬换行，反斜杠）。

这是普通换行
渲染为软换行（同一段落）。

显式 `<br>`：<br>这是 `<br>` 之后的一行。

## 2.5 裸 URL 自动链接（GFM 扩展）

www.example.com　https://example.com　someone@example.com　https://example.com/a_(b)

## 2.6 属性（Pandoc / markdown-it-attrs）

[带属性的文字]{.underline #span-id}

**粗体带属性**{.red}

---

# 三、列表

### 无序列表

- 苹果
- 香蕉
  - 嵌套项 1
    - 更深一层
  - 嵌套项 2
- 橘子

* 星号列表项
+ 加号列表项

### 有序列表

1. 第一步
2. 第二步
   1. 子步骤 2.1
   2. 子步骤 2.2
3. 第三步

使用右括号分隔符：

1) 第一项
2) 第二项
3) 第三项

从 5 开始编号：

5. 第五项
6. 第六项
7. 第七项

### 宽松列表（loose list）

- 第一段

  第二段（段间有空行）

- 另一个列表项

### 紧凑列表（tight list）

- 第一项
- 第二项
- 第三项

### 空列表项与空行开头

-
- 空项之后有内容

- 以空行开头的列表项

### 任务列表

- [x] 已完成的任务
- [ ] 未完成的任务
  - [x] 嵌套已完成
  - [ ] 嵌套未完成

### 混合内容列表

1. 包含代码的列表项：
   ```bash
   echo "hello"
   ```
2. 包含引用的列表项：
   > 引用内容
3. 包含表格的列表项：

   | A | B |
   |---|---|
   | 1 | 2 |

---

# 四、链接与图片

普通链接：[Example](https://example.com)
带标题链接：[Example](https://example.com "鼠标悬停提示")
参考式链接（完整）：[Markdown 官网][md-ref]
参考式链接（折叠）：[md-ref][]
参考式链接（快捷）：[md-ref]
空链接文字：[](https://example.com)
空 URL：<>（自动链接写法）

[md-ref]: https://commonmark.org "CommonMark"
[md-ref-2]: <https://example.com/path with spaces>

图片：![占位图](https://via.placeholder.com/120x60.png "占位图")

引用式图片：![引用图片][img-ref]

带链接的图片：[![图片](https://via.placeholder.com/80x40.png)](https://example.com)

带尺寸属性图片：![图片](https://via.placeholder.com/80x40.png){width=50% height=40}

[img-ref]: https://via.placeholder.com/60x30.png

锚点跳转：[回到顶部](#一标题)　[跳到自定义 ID](#custom-id)

链接属性（markdown-it-attrs）：[按钮](https://example.com){.btn target=_blank}

脚注式引用链接（见第九节）：[^1]

---

# 五、引用与提示框

> 一级引用
>
> 包含 **粗体** 和 `代码`。

>> 嵌套引用

> 引用中的列表：
> 1. 项目 A
> 2. 项目 B
>
> 引用中的代码：
>
> ```python
> print("quoted code")
> ```

引用懒续行（下一行不写 > 也属于引用）：

> 第一行
第二行仍然在引用里

## 5.1 GitHub Alerts（提示框）

> [!NOTE]
> 这是一条 NOTE 提示。

> [!TIP]
> 这是一条 TIP 提示。

> [!IMPORTANT]
> 这是一条 IMPORTANT 提示。

> [!WARNING]
> 这是一条 WARNING 提示。

> [!CAUTION]
> 这是一条 CAUTION 提示。

> [!NOTE] 自定义标题
> 带自定义标题的提示框。

## 5.2 Docusaurus / VuePress 容器语法

:::note 提示标题
容器内容，支持 **Markdown**。
:::

:::tip
小提示。
:::

:::warning
警告内容。
:::

:::info
信息内容。
:::

:::danger
危险内容。
:::

:::details 折叠容器
折叠内容。
:::

## 5.3 MkDocs 容器语法

!!! note "提示标题"
    缩进四格的容器内容。

!!! warning
    警告内容。

??? tip "可折叠"
    折叠内容。

---

# 六、代码块

### 缩进式代码块（4 空格）

    def hello():
        print("indented code block")

### 围栏式代码块（反引号）

```python
def fibonacci(n: int) -> list[int]:
    seq = [0, 1]
    while len(seq) < n:
        seq.append(seq[-1] + seq[-2])
    return seq[:n]

print(fibonacci(10))
```

### 波浪线围栏（~~~）

~~~python
print("tilde fenced code block")
~~~

### 代码块内嵌套反引号

````markdown
```python
print("nested fence")
```
````

### 带属性 / 行高亮的代码块

```python {1,3-4}
import sys

for i in range(3):
    print(i)
```

```js title="example.js" {2}
const a = 1;
console.log(a);
```

### 可执行块（Quarto / RMarkdown）

```{python}
#| label: fig-demo
#| echo: true
print("executable chunk")
```

```{r}
summary(cars)
```

### JavaScript / TypeScript

```javascript
const greet = (name) => `Hello, ${name}!`;
console.log(greet("world"));
```

```typescript
interface User { id: number; name: string }
const u: User = { id: 1, name: "Ada" };
```

### Bash / Shell

```bash
#!/usr/bin/env bash
set -euo pipefail
for i in {1..3}; do
  echo "loop $i"
done
```

### JSON / YAML

```json
{
  "name": "test",
  "version": 1,
  "nested": { "flag": true, "items": [1, 2, 3] }
}
```

```yaml
services:
  web:
    image: nginx:latest
    ports:
      - "80:80"
```

### SQL / Go / Rust / C / HTML / CSS

```sql
SELECT id, name FROM users WHERE active = TRUE ORDER BY id DESC LIMIT 10;
```

```go
package main
import "fmt"
func main() { fmt.Println("hi") }
```

```rust
fn main() { println!("hi"); }
```

```c
#include <stdio.h>
int main(void) { printf("hi\n"); return 0; }
```

```html
<div class="demo"><span>html</span></div>
```

```css
.demo { color: #f00; }
```

### Diff

```diff
@@ -1,3 +1,3 @@
-旧的一行
+新的一行
 保持不变
```

### 空语言标识

```
no language highlight
```

---

# 七、表格

| 左对齐 | 居中对齐 | 右对齐 |
|:-------|:--------:|-------:|
| 文本   | 文本     | 文本   |
| `code` | **粗体** | *斜体* |
| [链接](https://example.com) | ~~删除~~ | ==高亮== |
| 含转义竖线 `\|` 的单元格 | 数字 42 | ¥ 99.00 |
| 空单元格 |  | 结束 |

| 无表头样式说明 | 说明 |
|---|---|
| 紧凑写法 | 表格可写在段落中，如上方所示。 |

| 单元格内换行 | 说明 |
|---|---|
| 第一行<br>第二行 | 用 `<br>` 换行 |

| 前导/尾随管道省略 | B | C
|---|---|---|
| 1 | 2 | 3

---

# 八、分隔线

上方 `---`、中间 `***`、下方 `___` 均为分隔线。

***

___

---

# 九、脚注、定义列表、缩写、目录

正文里可以插入脚注[^1]，也可以自定义标识符[^note]，还可以多次引用同一个脚注[^1]。

[^1]: 这是第一个脚注。
[^note]: 这个脚注里还可以有 **格式** 和 `代码`，甚至[链接](https://example.com)。

## 9.1 定义列表（PHP Markdown Extra / Pandoc）

Markdown
:   一种轻量级标记语言，纯文本格式语法。

CommonMark
:   一个严格定义、高度兼容的 Markdown 规范。
:   由 CommonMark 组织维护。

GFM
:   GitHub Flavored Markdown，CommonMark 的扩展。

## 9.2 缩写（PHP Markdown Extra）

*[HTML]: Hyper Text Markup Language
*[CSS]: Cascading Style Sheets

HTML 与 CSS 的缩写会在渲染时展开为 title 提示。

## 9.3 目录标记

[TOC]

<!-- 部分渲染器用 [[toc]] 或 <!-- toc --> -->

---

# 十、数学公式

行内公式：质能方程 $E = mc^2$，二次方程求根 \(x = \frac{-b \pm \sqrt{b^2-4ac}}{2a}\)。

块级公式（`$$`）：

$$
\int_{0}^{\infty} e^{-x^2}\,\mathrm{d}x = \frac{\sqrt{\pi}}{2}
$$

块级公式（`\[ \]`）：

\[
\sum_{n=1}^{\infty} \frac{1}{n^2} = \frac{\pi^2}{6}
\]

带编号的公式（`\tag`）：

$$
E = mc^2 \tag{1}
$$

带标签与交叉引用（LaTeX 环境）：

\begin{equation}\label{eq:sum}
\sum_{i=1}^{n} i = \frac{n(n+1)}{2}
\end{equation}

引用公式 \eqref{eq:sum}。

盒子公式与文本：

$$
\boxed{a^2 + b^2 = c^2} \qquad \text{其中 } a,b,c \text{ 为直角三角形三边}
$$

方程组（cases）：

$$
\begin{cases}
x + y = 5 \\
2x - y = 1
\end{cases}
$$

矩阵：

$$
A = \begin{pmatrix}
a_{11} & a_{12} & a_{13} \\
a_{21} & a_{22} & a_{23} \\
a_{31} & a_{32} & a_{33}
\end{pmatrix}, \quad
\mathbf{v} = \begin{bmatrix} v_1 \\ v_2 \end{bmatrix}
$$

多行对齐（align）：

$$
\begin{align}
f(x) &= (x+1)^2 \\
     &= x^2 + 2x + 1 \\
f'(x) &= 2x + 2
\end{align}
$$

极限与导数：

$$
\lim_{x \to 0} \frac{\sin x}{x} = 1, \qquad
\frac{\mathrm{d}}{\mathrm{d}x} e^{ax} = a e^{ax}
$$

二项式与组合数：

$$
\binom{n}{k} = \frac{n!}{k!(n-k)!}
$$

求和上下标堆叠（substack）：

$$
\sum_{\substack{1 \le i \le n \\ i \text{ 为偶数}}} i
$$

分段函数：

$$
f(x) =
\begin{cases}
1, & x > 0 \\
0, & x = 0 \\
-1, & x < 0
\end{cases}
$$

---

# 十一、化学方程式

> 需要渲染器支持 **mhchem**（`\ce{}`）扩展，常见于带 KaTeX/MathJax mhchem 宏包的站点（如部分 Obsidian、Typora 主题、自建 Hugo/VuePress 配置）。

## 11.1 基础化学方程式

行内：水的电解 $\ce{2H2O -> 2H2 ^ + O2 ^}$，碳酸钙分解 $\ce{CaCO3 ->[\Delta] CaO + CO2 ^}$。

块级：

$$
\ce{2KMnO4 ->[\Delta] K2MnO4 + MnO2 + O2 ^}
$$

$$
\ce{CH4 + 2O2 ->[点燃] CO2 + 2H2O}
$$

$$
\ce{Zn + H2SO4 -> ZnSO4 + H2 ^}
$$

## 11.2 配平与条件标注

$$
\ce{2Al + Fe2O3 ->[高温] 2Fe + Al2O3}
$$

$$
\ce{N2 + 3H2 <=>[高温、高压][催化剂] 2NH3}
$$

$$
\ce{4NH3 + 5O2 ->[催化剂][\Delta] 4NO + 6H2O}
$$

## 11.3 离子方程式与可逆反应

$$
\ce{Ag+ + Cl- -> AgCl v}
$$

$$
\ce{H+ + OH- -> H2O}
$$

$$
\ce{CH3COOH <=> CH3COO- + H+}
$$

$$
\ce{CO3^2- + 2H+ -> H2O + CO2 ^}
$$

## 11.4 热化学方程式（焓变）

$$
\ce{C(s) + O2(g) -> CO2(g)} \quad \Delta H = -393.5\ \mathrm{kJ/mol}
$$

$$
\ce{2H2(g) + O2(g) -> 2H2O(l)} \quad \Delta H = -571.6\ \mathrm{kJ/mol}
$$

## 11.5 氧化还原（电子转移）

$$
\ce{2Na + Cl2 -> 2NaCl}
$$

$$
\ce{Cu + 4HNO3(浓) -> Cu(NO3)2 + 2NO2 ^ + 2H2O}
$$

$$
\ce{3Cu + 8HNO3(稀) -> 3Cu(NO3)2 + 2NO ^ + 4H2O}
$$

## 11.6 电化学（原电池 / 电解池）

$$
\ce{Zn - 2e- -> Zn^2+} \quad \text{（负极氧化）}
$$

$$
\ce{2H+ + 2e- -> H2 ^} \quad \text{（正极还原）}
$$

$$
\ce{2Cl- - 2e- -> Cl2 ^} \quad \text{（阳极）}
$$

## 11.7 沉淀符号与气体符号

$$
\ce{BaCl2 + Na2SO4 -> BaSO4 v + 2NaCl}
$$

$$
\ce{Na2CO3 + 2HCl -> 2NaCl + H2O + CO2 ^}
$$

## 11.8 有机化学方程式

$$
\ce{CH2=CH2 + Br2 -> CH2Br-CH2Br}
$$

$$
\ce{CH3CH2OH ->[浓 H2SO4][170^\circ C] CH2=CH2 ^ + H2O}
$$

$$
\ce{CH3COOH + C2H5OH <=>[浓 H2SO4][\Delta] CH3COOC2H5 + H2O}
$$

$$
\ce{C6H6 + HNO3 ->[浓 H2SO4][50-60^\circ C] C6H5NO2 + H2O}
$$

## 11.9 配离子与配合物

$$
\ce{Fe^3+ + 3SCN- <=> Fe(SCN)3}
$$

$$
\ce{Cu^2+ + 4NH3 -> [Cu(NH3)4]^2+}
$$

## 11.10 核反应（非化学反应，仅作格式参考）

$$
\ce{^{235}_{92}U + ^{1}_{0}n -> ^{141}_{56}Ba + ^{92}_{36}Kr + 3^{1}_{0}n}
$$

## 11.11 有机结构式（chemfig，需 chemfig 宏包）

```
\chemfig{H-C(-[2]H)(-[6]H)-C(-[2]H)(-[6]H)-O-H}
```

```
\chemfig{*6(-=-(-OH)=-=)}
```

```
\chemfig{CH_3-CH_2-CH(-[6]CH_3)-CH_3}
```

## 11.12 化学相关表格

| 物质 | 化学式 | 状态（标况） | 摩尔质量 (g/mol) |
|---|---|---|---|
| 水 | $\ce{H2O}$ | 液态 | 18.02 |
| 二氧化碳 | $\ce{CO2}$ | 气态 | 44.01 |
| 氯化钠 | $\ce{NaCl}$ | 固态 | 58.44 |
| 硫酸 | $\ce{H2SO4}$ | 液态 | 98.08 |
| 氢氧化钠 | $\ce{NaOH}$ | 固态 | 40.00 |

---

# 十二、Mermaid 图表

> 渲染器需支持 Mermaid 10/11。以下按官方图型关键字排列。

## 12.1 流程图（flowchart / graph）

```mermaid
flowchart LR
    A([开始]) --> B{条件判断}
    B -- 是 --> C[执行操作]
    B -- 否 --> D[跳过]
    C --> E[(数据库)]
    D --> E
    E --> F([结束])
```

## 12.2 带子图与样式的流程图

```mermaid
flowchart TD
    subgraph 前端
        A[页面] --> B[组件]
    end
    subgraph 后端
        C[API] --> D[Service]
    end
    B --> C
    D --> E[(DB)]
    classDef hot fill:#f96,stroke:#333,stroke-width:2px;
    class C hot;
    style E fill:#bbf,stroke:#333
    linkStyle 0 stroke:#f00,stroke-width:2px
    click C "https://example.com" "打开 API 文档"
```

## 12.3 带 init 配置与注释

```mermaid
%%{init: {"theme": "dark", "flowchart": {"curve": "basis"}}}%%
%% 这是 Mermaid 注释
flowchart LR
    A --> B
```

## 12.4 脑图（mindmap）

```mermaid
mindmap
  root((Markdown))
    文本
      标题
      列表
      引用
      脚注
    媒体
      图片
      链接
    图表
      Mermaid
      PlantUML
      ASCII
    数学
      KaTeX
      MathJax
      化学 mhchem
    工具
      Typora
      VS Code
      Obsidian
```

## 12.5 树状图（树形 flowchart）

```mermaid
flowchart TD
    Root[根节点] --> A[分支 A]
    Root --> B[分支 B]
    A --> A1[叶子 A1]
    A --> A2[叶子 A2]
    B --> B1[叶子 B1]
    B --> B2[叶子 B2]
    B2 --> B2a[更深的叶子]
```

## 12.6 时序图（sequenceDiagram）

```mermaid
sequenceDiagram
    actor U as 用户
    participant C as 客户端
    participant S as 服务器
    participant DB as 数据库
    U->>C: 输入请求
    C->>S: HTTP 请求
    S->>DB: 查询
    DB-->>S: 结果集
    S-->>C: JSON 响应
    C-->>U: 渲染页面
    Note over U,S: 一次完整交互
    alt 成功
        S-->>C: 200 OK
    else 失败
        S-->>C: 500 Error
    end
    loop 每 30 秒
        C->>S: 心跳
    end
```

## 12.7 类图（classDiagram）

```mermaid
classDiagram
    class Animal {
        +String name
        +int age
        +eat()
        +sleep()
    }
    class Dog {
        +bark()
    }
    class Cat {
        +meow()
    }
    Animal <|-- Dog
    Animal <|-- Cat
    Dog "1" --> "0..*" Owner : 被饲养
```

## 12.8 状态图（stateDiagram-v2）

```mermaid
stateDiagram-v2
    [*] --> 待支付
    待支付 --> 已支付: 支付成功
    待支付 --> 已关闭: 超时取消
    已支付 --> 已发货: 仓库出库
    已发货 --> 已完成: 确认收货
    已完成 --> [*]
    已关闭 --> [*]
```

## 12.9 ER 图（erDiagram）

```mermaid
erDiagram
    USER ||--o{ ORDER : places
    ORDER ||--|{ ORDER_ITEM : contains
    PRODUCT ||--o{ ORDER_ITEM : "被购买"
    USER {
        int id PK
        string username
        string email
    }
    ORDER {
        int id PK
        datetime created_at
        string status
    }
    ORDER_ITEM {
        int id PK
        int quantity
        decimal price
    }
    PRODUCT {
        int id PK
        string name
        decimal price
    }
```

## 12.10 甘特图（gantt）

```mermaid
gantt
    title 项目排期
    dateFormat YYYY-MM-DD
    section 设计阶段
    需求分析 :done, a1, 2026-01-01, 7d
    原型设计 :active, a2, after a1, 5d
    section 开发阶段
    前端开发 :b1, after a2, 14d
    后端开发 :b2, after a2, 14d
    section 测试上线
    联调测试 :c1, after b1, 7d
    正式发布 :milestone, after c1, 0d
```

## 12.11 饼图（pie）

```mermaid
pie showData
    title 浏览器市场份额
    "Chrome" : 65
    "Safari" : 15
    "Edge" : 8
    "Firefox" : 7
    "其他" : 5
```

## 12.12 Git 提交图（gitGraph）

```mermaid
gitGraph
    commit id: "init"
    commit id: "base"
    branch develop
    checkout develop
    commit id: "feat-a"
    commit id: "feat-b"
    checkout main
    merge develop id: "merge-dev"
    branch hotfix
    checkout hotfix
    commit id: "fix"
    checkout main
    merge hotfix id: "hotfix-merged"
    commit id: "v1.0"
```

## 12.13 用户旅程（journey）

```mermaid
journey
    title 购物体验旅程
    section 发现
      浏览首页: 4: 用户
      搜索商品: 5: 用户
    section 决策
      查看详情: 3: 用户
      对比评价: 2: 用户
    section 购买
      下单支付: 5: 用户, 系统
      收到商品: 4: 用户
```

## 12.14 象限图（quadrantChart）

```mermaid
quadrantChart
    title 功能优先级评估
    x-axis 低收益 --> 高收益
    y-axis 低成本 --> 高成本
    quadrant-1 优先投入
    quadrant-2 谨慎评估
    quadrant-3 顺手可做
    quadrant-4 暂缓实施
    登录优化: [0.8, 0.2]
    消息推送: [0.6, 0.4]
    主题换肤: [0.3, 0.3]
    全平台重构: [0.7, 0.9]
```

## 12.15 桑基图（sankey-beta）

```mermaid
sankey-beta
家庭支出,餐饮,25
家庭支出,住房,30
家庭支出,交通,10
家庭支出,娱乐,15
家庭支出,储蓄,20
收入,工资,80
收入,投资,20
工资 --> 家庭支出
投资 --> 家庭支出
```

## 12.16 折线 / 柱状图（xychart-beta）

```mermaid
xychart-beta
    title "月度销量"
    x-axis ["1月", "2月", "3月", "4月", "5月"]
    y-axis "销量" 0 --> 100
    bar [20, 45, 30, 70, 55]
    line [20, 45, 30, 70, 55]
```

## 12.17 块图（block-beta）

```mermaid
block-beta
    columns 3
    Frontend["前端"]:3
    space:3
    Backend["后端"]:3
    space:3
    DB["数据库"]:3
    Frontend --> Backend
    Backend --> DB
    DB --> Backend
```

## 12.18 时间线（timeline）

```mermaid
timeline
    title 项目里程碑
    2024 : 立项启动 : 需求评审
    2025 : 内测版本 : 公开测试 : 反馈收集
    2026 : 正式发布 : 2.0 大版本
```

## 12.19 看板（kanban）

```mermaid
kanban
    待办 To Do
        [ ] 编写文档
        [ ] 补充用例
    进行中 Doing
        [!] 修复 Bug #42
    已完成 Done
        [x] 发布 v1.0
        [x] 搭建 CI
```

## 12.20 架构图（architecture-beta，Mermaid 11.1+）

```mermaid
architecture-beta
    group api(cloud)[API 层]
    service db(database)[数据库] in api
    service server(server)[应用服务器] in api
    service cache(disk)[缓存]
    db:L -- R:server
    server:R -- L:cache
```

## 12.21 雷达图（radar-beta，Mermaid 11.2+）

```mermaid
radar-beta
    title 能力评估
    axis A, B, C, D, E
    curve 候选方案 {3, 4, 5, 2, 4}
    curve 竞品方案 {4, 3, 3, 5, 2}
    max 5
```

## 12.22 矩形树图（treemap-beta，Mermaid 11.2+）

```mermaid
treemap-beta
"总计"
    "文本类": 30
    "图表类": 40
    "代码类"
        "Python": 10
        "Bash": 20
```

## 12.23 数据包图（packet-beta，Mermaid 11.3+）

```mermaid
packet-beta
    title TCP 头部
    0-15: "Source Port"
    16-31: "Destination Port"
    32-63: "Sequence Number"
    64-95: "Acknowledgment Number"
```

## 12.24 需求图（requirementDiagram）

```mermaid
requirementDiagram
    requirement test_req {
        id: 1
        text: 测试需求
        risk: high
        verifymethod: test
    }
    element test_entity {
        type: simulation
    }
    test_entity - satisfies -> test_req
```

## 12.25 C4 图（C4Context）

```mermaid
C4Context
    title 系统上下文
    Person(customer, "用户", "使用系统的客户")
    System(core, "核心系统", "提供主要能力")
    System_Ext(mail, "邮件系统", "发送通知")
    Rel(customer, core, "使用")
    Rel(core, mail, "发送邮件")
```

## 12.26 ZenUML 时序（zenuml）

```mermaid
zenuml
    title ZenUML 示例
    Alice->Bob: 请求
    Bob->Alice: 响应
```

## 12.27 韦恩图（venn-beta，Mermaid 11.6+）

```mermaid
venn-beta
    title 集合关系
    set A
    set B
    union A,B
```

## 12.28 鱼骨图（ishikawa-beta，Mermaid 11.6+）

```mermaid
ishikawa-beta
    title 缺陷原因分析
    问题: 登录失败
    代码
        逻辑错误
        空指针
    环境
        网络抖动
        配置错误
```

## 12.29 树视图（treeView-beta，Mermaid 11.7+）

```mermaid
treeView-beta
    - 根目录
        - src
            - main.ts
            - util.ts
        - README.md
```

## 12.30 沃德利地图（wardley-beta，Mermaid 11.9+）

```mermaid
wardley-beta
    title 业务地图
    anchor 用户 [0.9, 0.2]
    component 网站 [0.6, 0.7]
    用户 --> 网站
```

## 12.31 泳道图（swimlane-beta，Mermaid 11.12+）

```mermaid
swimlane-beta
    subgraph 用户侧
        A[下单] --> B[支付]
    end
    subgraph 系统侧
        C[校验库存] --> D[扣减库存]
    end
    B --> C
```

## 12.32 事件建模（eventmodeling-beta）

```mermaid
eventmodeling-beta
    tf 商品 [用户] as 浏览商品
    tf 购物车 as 加入购物车
    ev 商品已加入购物车
```

---

# 十三、其他图表语法

### 13.1 PlantUML

```plantuml
@startuml
left to right direction
actor 用户
actor 管理员
rectangle 系统 {
  usecase "登录" as UC1
  usecase "下单" as UC2
  usecase "审核订单" as UC3
}
用户 --> UC1
用户 --> UC2
管理员 --> UC1
管理员 --> UC3
UC2 ..> UC3 : <<include>>
@enduml
```

```plantuml
@startuml
start
:打开应用;
if (已登录?) then (是)
  :进入首页;
else (否)
  :跳转登录页;
  :输入账号密码;
endif
:浏览内容;
stop
@enduml
```

### 13.2 D2

```d2
direction: right
user -> app: 请求
app -> db: 查询
app -> cache: 读取
db: PostgreSQL {
  shape: cylinder
}
```

### 13.3 Graphviz DOT

```dot
digraph G {
    rankdir=LR;
    A [label="开始", shape=ellipse];
    B [label="处理", shape=box];
    C [label="结束", shape=ellipse];
    A -> B -> C;
}
```

### 13.4 Wavedrom（时序波形）

```wavedrom
{ "signal": [
  { "name": "clk",  "wave": "p......" },
  { "name": "data", "wave": "x.345x.", "data": ["head", "body", "tail"] }
]}
```

### 13.5 Vega-Lite

```vega-lite
{
  "mark": "bar",
  "encoding": {
    "x": {"field": "a", "type": "nominal"},
    "y": {"field": "b", "type": "quantitative"}
  },
  "data": {"values": [{"a": "A", "b": 28}, {"a": "B", "b": 55}]}
}
```

### 13.6 ECharts

```echarts
option = {
  xAxis: { type: 'category', data: ['A', 'B', 'C'] },
  yAxis: { type: 'value' },
  series: [{ data: [10, 20, 30], type: 'bar' }]
};
```

### 13.7 Nomnoml

```nomnoml
[用户]->[前端]
[前端]->[后端]
[后端]->[数据库]
```

---

# 十四、ASCII 字符画

### 14.1 简单流程

```
+--------+     +--------+     +--------+
| 开始   | --> | 处理   | --> | 结束   |
+--------+     +--------+     +--------+
```

### 14.2 树形结构

```
root
├── dir1
│   ├── file1.txt
│   └── file2.txt
├── dir2
│   └── file3.txt
└── README.md
```

### 14.3 表格风格

```
+------+------+------+
| 编号 | 名称 | 数量 |
+------+------+------+
| 001  | 苹果 | 3    |
| 002  | 香蕉 | 5    |
+------+------+------+
```

### 14.4 化学装置示意（字符画）

```
   ┌─────┐
   │ 分液 │
   │ 漏斗 │
   └──┬──┘
      │
   ┌──┴──┐
   │ 锥形 │
   │ 瓶   │
   └─────┘
```

---

# 十五、HTML 与折叠面板

## 15.1 details / summary

<details>
<summary>点击展开 / 收起</summary>

折叠内容可以是任意 Markdown：

- 列表
- `代码`
- > 引用
- 化学：$\ce{H2O}$

</details>

<details open>
<summary>默认展开</summary>

内容。

</details>

## 15.2 HTML 块与内联标签

<div align="center">
  <b>居中文字</b><br>
  <i>HTML 标签测试</i><br>
  <img src="https://via.placeholder.com/100x40.png" alt="html img">
</div>

<table>
  <tr><th>HTML 表格</th><th>说明</th></tr>
  <tr><td>原生 table</td><td>HTML block 类型 6</td></tr>
</table>

<pre>
  pre 块，内容不解析 Markdown
</pre>

<script type="text/javascript">
  // HTML block 类型 1
  console.log("raw script block");
</script>

<style>
  /* HTML block 类型 1 */
  .x { color: red; }
</style>

<!-- HTML block 类型 2：注释 -->

<?php echo "处理指令（HTML block 类型 3）"; ?>

<!DOCTYPE html>

<![CDATA[ CDATA 块（HTML block 类型 5） ]]>

<kbd>Ctrl</kbd>+<kbd>S</kbd>　<mark>高亮</mark>　<abbr title="HyperText Markup Language">HTML</abbr>　<small>小字</small>　<del>del</del>　<ins>ins</ins>

<details markdown="1">
<summary>markdown="1" 属性（部分渲染器支持）</summary>

- 块内 Markdown 被解析

</details>

---

# 十六、Pandoc 扩展语法

### 16.1 Fenced div

::: {.warning #warn-1}
这是一个带 class 和 id 的 fenced div。
:::

:::: {.columns}
::: {.column width="50%"}
左栏
:::
::: {.column width="50%"}
右栏
:::
::::

### 16.2 Bracketed span 与 link attributes

[被 span 包裹的文字]{.highlight #s1}

[带属性的链接](https://example.com){.btn rel="noopener" target="_blank"}

### 16.3 引用（citation）

Pandoc 引用：[@doe99]，多引用：[@doe99; @smith2000]，行内：-@doe99 [p. 33]，抑制作者：[-@doe99]。

### 16.4 Line block

| The limerick packs laughs anatomical
| In space that is quite economical.
| But the good ones I've seen
| So seldom are clean

### 16.5 Grid table

+---------------+---------------+
| Fruit         | Price         |
+===============+===============+
| Bananas       | $1.34         |
+---------------+---------------+
| Oranges       | $2.10         |
+---------------+---------------+

### 16.6 Simple table

  Right     Left     Center     Default
-------     ------ ----------   -------
     12     12        12            12
    123     123       123          123

Table: 简单表格标题

### 16.7 Raw block / raw inline

```{=html}
<div class="raw">raw HTML block</div>
```

```{=latex}
\textbf{raw LaTeX block}
```

---

# 十七、Obsidian / MDX 风格语法

### 17.1 Obsidian

- Wikilink：[[Note Name]]、[[Note Name|显示文字]]、[[Note#Heading]]、[[Note#^block-id]]
- Embed：![[image.png]]、![[Note#Heading]]
- 块引用 ID：^block-id
- 标签：#tag #nested/tag
- 注释：%%这是注释%%
- Callout：

> [!note] 标题
> 内容

> [!tip]- 折叠的 callout
> 内容

> [!warning] 警告
> 内容

- Dataview 查询块：

```dataview
LIST FROM "folder" WHERE file.mtime > date(today) - dur(7 days)
```

### 17.2 MDX

```mdx
import { Chart } from './components/Chart'

export const meta = { title: 'MDX 示例' }

# MDX 标题

<Chart data={[1, 2, 3]} />

{/* JSX 注释 */}
```

### 17.3 Markdown 内嵌 HTML 注释

<!-- 普通注释，多数渲染器隐藏 -->

---

# 十八、综合大杂烩

> **提示**：下面这一段同时包含 [链接](https://example.com)、`代码`、~~删除线~~、$E=mc^2$、$\ce{H2O}$ 以及图片。
>
> ![综合图片](https://via.placeholder.com/200x80.png)

1. 第一项：`npm install`
2. 第二项：

   ```bash
   npm run build
   ```

3. 第三项表格：

   | 键 | 值 |
   |---|---|
   | status | ok |
   | count | 3 |

- [x] 检查数学渲染：$\sqrt{2}$、$\alpha\beta\gamma$
- [x] 检查化学渲染：$\ce{2H2 + O2 -> 2H2O}$
- [x] 检查脚注与提示框：见 [第九节](#九脚注定义列表缩写目录) 与 [5.1](#51-github-alerts提示框)
- [ ] 检查 Mermaid 是否报错：见 [第 12 节](#十二mermaid-图表)
- [ ] 检查 PlantUML / D2 / DOT 是否报错：见 [第 13 节](#十三其他图表语法)

| 检查项 | 状态 |
|:-------|:----:|
| 标题 | ✅ |
| 列表 | ✅ |
| 代码块 | ✅ |
| 表格 | ✅ |
| 数学公式 | ✅ |
| 化学方程式 | ✅ |
| Mermaid | ✅ |
| PlantUML / D2 / DOT | ✅ |
| Pandoc 扩展 | ✅ |
| Obsidian / MDX | ✅ |

---

*文件结束 · Generated 2026-12-17*
