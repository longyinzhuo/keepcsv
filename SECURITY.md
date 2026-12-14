# Privacy and security

KeepCSV runs on your device. The standalone HTML contains its own scripts and styles and uses a local web worker. Its content security policy denies network connections. File contents are never submitted to a server by the converter. A hosting service may log ordinary visits to a hosted copy. For sensitive input, download the standalone HTML, verify the published digest when available, disconnect from the network and use a trusted browser profile.

- Every cell in the workbook is an inline string with a text number format. The writer creates no formulas, macros, external relationships or automatic links. Converting the result back to CSV or pasting a value into another program may cause that program to interpret it.
- The CLI stores a temporary workbook next to the target and removes it on ordinary errors. Interrupting or killing a process may leave a partial `.keepcsv-*.tmp` file. Use a directory you control.
- The offline app releases its workbook reference on reset. Browser history, downloads, clipboard contents, extensions, input methods and operating system backups are outside the app’s control. Treat exported files as sensitive as the originals.
- Browser size guards and spreadsheet limits help prevent accidental overload. A particularly wide record can still require substantial memory. Run unattended conversions with appropriate resource limits.

## Reporting

Use the repository's **Security** tab and **Report a vulnerability** if private reporting is enabled. If it is unavailable, open a short issue asking for a private contact channel. Do not post sensitive data, unpublished vulnerability details or a real customer workbook. Include only the affected version and the component until a private channel is available.

如涉及安全问题，请优先使用仓库的私密漏洞报告功能。若暂未开放，可以先提交简短的联系请求。请勿在公开讨论中粘贴隐私数据、未公开的漏洞细节或真实客户文件。
