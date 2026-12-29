"""Check the release locally or publish a reviewed main commit and its tag."""
import argparse
import json
import re
import subprocess
from datetime import date
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parent
REPO = "Zayn0329/A-share-sector-analysis"
BRANCH = "refs/heads/main"


def git(*args):
    return subprocess.check_output(
        ["git", *args], cwd=ROOT, encoding="utf-8", errors="replace"
    ).strip()


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def read(path):
    return (ROOT / path).read_text(encoding="utf-8-sig")


def check():
    version = json.loads(read("package.json"))["version"]
    require(re.fullmatch(r"\d+\.\d\.\d", version), "请核对项目的三段式版本号")
    major, minor, patch = version.split(".")
    label = f"v{major}.{minor}{patch}"
    require(f'AssemblyVersion("{version}.0")' in read("desktop/Money.cs"), "桌面版本号不匹配")
    doc = read("README.md")
    current = re.search(r"当前版本：(v[\d.]+)\*\*（(\d{4}-\d{2}-\d{2})）", doc)
    require(current and current[1] == label, "README 当前版本不匹配")
    stamp = date.fromisoformat(current[2]).isoformat()
    for section in ("一、目前版本功能总览", "二、版本更新", "十、版本记录"):
        require(f"## {section}" in doc, f"缺少 README 章节 {section}")
    for text, prefix, expected in [
        (doc, "### v", f"### {label}（{stamp}）"),
        (doc, "| **v", f"| **{label}** | **{stamp}** |"),
        (read("CHANGELOG.md"), "## v", f"## {label} — {stamp}"),
    ]:
        first = next((line for line in text.splitlines() if line.startswith(prefix)), "")
        require(first.startswith(expected), f"最新版本记录应以 {expected} 开头")
    require(f"{REPO}/raw/refs/heads/main/Money.exe" in doc, "请核对下载地址")
    assets = {"server.js", "public/index.html", "public/styles.css", "public/app.js", 'indicators.js','public/menu.js','public/money.css','public/desk.html','public/desk.js','public/regime.js','public/compare.html','public/compare.css','public/compare.js','active.js','indices.js','environment.js','collect.js','public/environment.html','public/environment.css','public/board.js'}
    public_files = assets | {
        ".gitignore", ".vscode/tasks.json", "README.md", "CHANGELOG.md", "Money.exe",
        "desktop/build.ps1", "desktop/Money.cs", "desktop/Money.ico", "package.json",
        "environment.test.js", "indices.test.js", "indicators.test.js", "upload_to_github.py",
        "remove_autostart.vbs", "run_hidden.vbs", "setup_autostart.vbs",
        "start.bat", "status.bat", "stop.bat",
    }
    tracked = set(git("ls-files").splitlines())
    require(tracked == public_files, "公开文件清单不一致，请核对暂存区和发布清单")
    groups = re.findall(r"^    \['([^']+)'", read("public/menu.js"), re.M)
    require(groups == ["市场概览", "市场环境", "副屏盯盘"], "请核对公开版导航")
    with ZipFile(ROOT / "Money.exe") as bundle:
        require(set(bundle.namelist()) == assets | {"LICENSE", "node.exe"}, "程序包文件清单异常")
        require(bundle.testzip() is None, "程序包损坏")
        for name in assets:
            require(bundle.read(name).replace(b"\r\n", b"\n") == read(name).encode(),
                    f"请重新打包，程序内 {name} 与源码不一致")
    print(f"{label}  {stamp}  文档与内嵌资源检查通过", flush=True)
    return label


def publish(label):
    require(git("symbolic-ref", "HEAD") == BRANCH, "请在 main 分支发布")
    require(not git("status", "--porcelain"), "请先审核并提交变更")
    remote = git("remote", "get-url", "--push", "--all", "origin").removesuffix(".git")
    require(remote in (f"https://github.com/{REPO}", f"git@github.com:{REPO}"), "请核对 origin")
    sha = git("rev-parse", "HEAD")
    tag = f"refs/tags/{label}"
    # Never overwrite a tag, force push, or publish a partial release.
    refs = dict(line.split()[::-1] for line in git("ls-remote", "origin", BRANCH, tag).splitlines())
    require(refs.get(tag, sha) == sha, "版本标签已被其他提交使用")
    if refs.get(BRANCH) != sha:
        require(refs.get(BRANCH), "未找到远端 main 分支")
        require(git("rev-list", "--parents", "-1", sha).split()[1:] == [refs[BRANCH]],
                "请只发布基于远端 main 的单次审核提交")
        files = set(git("diff", "--name-only", refs[BRANCH], sha).splitlines())
        required = {"README.md", "CHANGELOG.md", "Money.exe", "package.json", "desktop/Money.cs"}
        require(required <= files, f"版本提交缺少 {sorted(required - files)}")
    git("push", "--atomic", "origin", f"{sha}:{BRANCH}", f"{sha}:{tag}")
    lines = git("ls-remote", "origin", BRANCH, tag).splitlines()
    require(set(lines) == {f"{sha}\t{BRANCH}", f"{sha}\t{tag}"}, "远端校验失败")
    print(f"https://github.com/{REPO}/commit/{sha}")


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    mode = cli.add_mutually_exclusive_group()
    mode.add_argument("--check", action="store_true", help="仅检查，默认行为")
    mode.add_argument("--publish", action="store_true", help="发布已审核的提交并核对远端")
    args = cli.parse_args()
    release = check()
    if args.publish:
        publish(release)
