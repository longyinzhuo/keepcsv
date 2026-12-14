# KeepCSV

[English](README.md) · [v1.0.0 发行说明](https://github.com/longyinzhuo/keepcsv/releases/tag/v1.0.0) · [反馈问题](https://github.com/longyinzhuo/keepcsv/issues/new/choose) · [MIT 许可证](LICENSE)

**把 CSV 转成 Excel，保留原来的每一位。** KeepCSV 将每个字段写成真正的 `.xlsx` 文本单元格。商品编号不会丢掉前导零，长订单号不会被四舍五入，类似公式的备注也会原样显示。离线网页和命令行使用同一套转换逻辑。

**[下载离线版（ZIP）](https://raw.githubusercontent.com/longyinzhuo/keepcsv/3b52472c4fff24daa49260fa38431659a335f1fa/v1.0.0/KeepCSV-1.0.0-offline.zip)** · [命令行安装包](https://raw.githubusercontent.com/longyinzhuo/keepcsv/3b52472c4fff24daa49260fa38431659a335f1fa/v1.0.0/keepcsv-1.0.0.tgz) · [完整源码](https://raw.githubusercontent.com/longyinzhuo/keepcsv/3b52472c4fff24daa49260fa38431659a335f1fa/v1.0.0/keepcsv-1.0.0-source.zip) · [SHA-256 校验和](https://raw.githubusercontent.com/longyinzhuo/keepcsv/3b52472c4fff24daa49260fa38431659a335f1fa/v1.0.0/SHA256SUMS.txt)

![KeepCSV 中文界面，显示前导零、18 位订单号及单元格明细](docs/preview-zh.png)

## 直接使用

1. 解压离线版，用新版浏览器打开 **`KeepCSV/index.html`**。如果下载的是源码包，请打开项目根目录中的 `index.html`。无需安装或登录，下载后可以断网使用。
2. 拖放 CSV、TSV 或 TXT 文件，也可以粘贴表格数据。核对预览中的列数、中文、长编号等。旧版中文系统导出的文件出现乱码时，可以尝试选择 **GB18030**。
3. 点击 **下载 XLSX**，在 Excel 或其他表格软件中打开。建议保留原始 CSV 作为核对依据。

打开页面后，转换器会自动读取[中文示例](examples/orders.zh-CN.csv)并生成预览。点击单元格或在预览区内使用方向键，可以查看原文。黄色底纹标出表格软件容易自动改写的内容。选择**查看明细**可了解各类提示的数量和首个位置。提示仅供参考，所有字段都会写成文本。

| CSV 中的原文         | 工作簿中的文本       | 适用场景             |
| -------------------- | -------------------- | -------------------- |
| `000284`             | `000284`             | 商品编号、邮编       |
| `782945160203847261` | `782945160203847261` | 订单号、物流单号     |
| `03-04`              | `03-04`              | 原始日期或其他编码   |
| `1E10`               | `1E10`               | 像科学计数法的库位名 |
| `=2+2`               | `=2+2`               | 本来就包含等号的备注 |

**所有列按文本写入**，包括金额和日期。要计算合计，请在表格软件中把相应列转为数字。若导入前已经丢失了某些数字，KeepCSV 无法恢复它们。

## 命令行

使用 Node.js 22 或更新版本。命令行没有第三方运行时依赖。在解压后的目录中可直接执行以下命令。

```sh
node bin/keepcsv.mjs examples/orders.zh-CN.csv orders.xlsx
node bin/keepcsv.mjs --check --json examples/orders.csv
node bin/keepcsv.mjs --encoding gb18030 --delimiter semicolon export.csv export.xlsx
```

如果希望直接使用 `keepcsv` 命令，可在源码目录执行 `npm install --global . --ignore-scripts`，也可对已下载的本地安装包执行 `npm install --global ./keepcsv-1.0.0.tgz --ignore-scripts`。无需从公共软件仓库查找同名包。

| 选项              | 用途                                                                                              |
| ----------------- | ------------------------------------------------------------------------------------------------- |
| `-d, --delimiter` | `auto` 自动、`comma` 逗号、`tab` 制表符、`semicolon` 分号、`pipe` 竖线                            |
| `-e, --encoding`  | `auto`、`utf-8`、`utf-16le`、`utf-16be`、`gb18030`、`big5`、`shift_jis`、`euc-kr`、`windows-1252` |
| `--no-header`     | 不为首行添加样式、冻结或筛选                                                                      |
| `--strict`        | 列数与第一行不一致时停止并报错                                                                    |
| `--check`         | 只验证输入，不生成工作簿                                                                          |
| `--json`          | 输出计数、位置和解析设置，不含单元格原文                                                          |
| `-f, --force`     | 成功转换后才替换已有的普通输出文件                                                                |

省略目标文件名时，默认将扩展名改为 `.xlsx`。使用 `-` 从标准输入读入时，除了 `--check` 模式外均需给出目标文件名。命令行先在目标目录内写临时文件，成功后默认通过硬链接生成最终文件，避免误覆盖。因此请使用支持硬链接的文件系统。强制替换使用重命名，程序会拒绝覆盖输入文件本身。

成功的退出码为 `0`，输入校验或格式限制错误为 `2`，参数或读写错误为 `1`。JSON 模式的成功报告写入标准输出，错误写入标准错误。请注意文件路径本身可能包含隐私信息。

## 格式与限制

- 自动编码接受 UTF-8 或带字节顺序标记的 UTF-16。其他编码需要手动选择。无法解码时会停止转换。不同编码可能恰好都能读取同一组字节，请核对预览。
- 分隔符检测最多取开头的 64 KiB 和 32 条非空逻辑记录，忽略引号内的分隔符。批量处理时建议显式指定已知的分隔符。
- 支持双引号包裹的字段、两个连续双引号表示的引号、字段内换行、空白、空行及空字段。文件末尾的单个换行符结束最后一行。浏览器可能规范化粘贴内容中的换行，对换行有严格要求时请直接导入文件。
- 表头选项仅影响样式、冻结与筛选，首行仍保留在数据中。各行列数不一致时默认显示提示。缺少字段和显式空字段在工作表 XML 中可区分。
- 预览最多显示 100 行、24 列，过长内容会在预览中截短。工作簿包含全部通过校验的数据。每张表最多 1,048,576 行、16,384 列，每个单元格最多 32,767 个 UTF-16 代码单元、253 个换行符。不支持的 XML 字符会触发错误。
- 网页输入上限为 32 MiB，工作表 XML 上限为 192 MiB。大文件建议用命令行，分块读写时只需保留用于估算列宽的样本和当前记录。极宽的单行仍会消耗较多内存。采用 ZIP32，每个成员及整个压缩包均须小于 4 GiB。
- 其他软件再次另存时，可能规范化空单元格、换行或转义序列。再次导出 CSV 会丢失单元格的文本类型，重新打开时需注意公式解释风险。

## 参与开发

只需 Node.js 即可运行 `npm test`。要重新构建网页，请先运行 `npm ci`，再运行 `npm run build`。请修改 `web/` 或 `src/` 下的源文件后重新构建，避免手改自动生成的 `index.html`。

参阅 [JavaScript 接口](docs/api.md)、[验证记录](docs/validation.md)、[贡献指南](CONTRIBUTING.md)、[隐私和安全](SECURITY.md)及[更新日志](CHANGELOG.md)。初版实现和测试使用 OpenAI Codex 辅助开发。项目采用 [MIT 许可证](LICENSE)。
