"""主题背景布上新 Agent 工作台；统一消费 results.json 与 SQLite。"""
from pathlib import Path
from html import escape
import json
import os
import sqlite3
import subprocess
import sys

import streamlit as st
# Streamlit 的脚本执行环境可能不含项目目录，显式加入以加载本地模块。
sys.path.insert(0, str(Path(__file__).resolve().parent))
from demo_mode import is_demo_readonly, open_app_db
from demo_approval import (apply_demo_approvals, record_demo_decision,
                           batch_demo_decide, reset_demo_approvals,
                           approval_records_rows)
from approval_service import submit_approval, missing_approval_columns
from ui_state import count_statuses, approval_groups, status_label
from workspace_data import (task_rows, compliance_rows, current_run_compliance,
                            store_rows, store_slots, store_assignment_rows,
                            monitor_rows, monitor_summary, monitor_run_meta,
                            approval_history, evaluation_history)
from dashboard_visuals import (styled_rows, thumbnail_url, donut_chart,
                               bar_chart, compliance_chart, group_accuracy,
                               badge_text, risk_badge, stage_label,
                               format_task_stage)
from intake_service import (ALL_STORES, PIPELINE_STAGES, advance_intake_task,
                            create_sourcing_tasks, create_upload_task,
                            format_extracted_fields, handle_intake_message,
                            intake_stage_badge)
from shop_state import (PLATFORMS, batch_set_enabled, batch_update_position,
                        bind_demo_shop, init_shop_state, merged_shop_cards,
                        toggle_shop_enabled, update_shop_position)

ROOT = Path(__file__).resolve().parent
DB = ROOT / "output" / "products.db"
RESULTS = ROOT / "output" / "results.json"
DEMO_READONLY = is_demo_readonly()

st.set_page_config(page_title="ListingGuard · 上新智审", page_icon=":material/verified_user:", layout="wide")

# CSS 独立放置，页面只读时也只注入样式，不执行脚本。
st.markdown("<style>" + (ROOT / "glass.css").read_text(encoding="utf-8") + "</style>",
            unsafe_allow_html=True)


def page_title(label, icon):
    st.title(label, icon=icon)
    st.markdown('<div class="lg-brand">ListingGuard / 上新智审</div>', unsafe_allow_html=True)


def image_path(result):
    return ROOT / "demo_images" / Path(result["image_path"]).name


def connect():
    return open_app_db(DB, readonly=DEMO_READONLY)


def load_results():
    if not RESULTS.exists():
        return None
    data = json.loads(RESULTS.read_text(encoding="utf-8"))
    items = data.get("items", [])
    if not items or data.get("coverage") != f"{len(items)}/{len(items)}":
        raise ValueError("results.json 不是完整的评测结果")
    return data


def load_products(db):
    return {row["id"]: dict(row) for row in db.execute(
        "SELECT id,theme,style,size,material,cost_cents,image_path,status FROM products ORDER BY id")}


def source_data():
    data = load_results()
    if data is None:
        st.warning("尚无 results.json。请在已配置模型环境变量的终端运行 py evaluate.py。")
        st.stop()
    db = connect()
    return data, db, load_products(db)


def demo_decisions():
    st.session_state.setdefault("demo_approvals", {})
    return st.session_state["demo_approvals"]


def latest_approval(db, product_id):
    row = db.execute(
        "SELECT approver,result,reason,created_at FROM approvals WHERE product_id=? "
        "ORDER BY id DESC LIMIT 1", (product_id,)).fetchone()
    return dict(row) if row else None


def effective_items(raw_items):
    """公开演示版叠加 session_state 会话审批；本地完整版严格返回原始数据。"""
    if DEMO_READONLY:
        return apply_demo_approvals(raw_items, demo_decisions())
    return raw_items


def intake_tasks():
    st.session_state.setdefault("intake_tasks", [])
    return st.session_state["intake_tasks"]


def get_shop_state(db):
    slots = store_slots(db)
    state = init_shop_state(slots, st.session_state.get("shop_state"))
    st.session_state["shop_state"] = state
    return state, slots


def get_shop_cards(db):
    state, slots = get_shop_state(db)
    snap = load_results()
    raw_items = snap["items"] if snap else []
    eff_items = effective_items(raw_items)
    cnts = count_statuses(eff_items)
    return merged_shop_cards(state, slots, blocked_total=cnts["blocked"], held_total=cnts["held"]), state, slots


def _store_picker(key_prefix):
    """单店 / 多选 / 全部 6 店选择器。"""
    p_l, p_r = st.columns([3.8, 1.0], vertical_alignment="center")
    default_stores = st.session_state.get(f"{key_prefix}_stores") or list(ALL_STORES)
    picked = p_l.multiselect(
        "上架店铺",
        options=list(ALL_STORES),
        default=default_stores,
        key=f"{key_prefix}_stores",
        placeholder="选择目标店铺（单店 / 多选 / 全部6店）",
    )
    if p_r.button("全部6店", key=f"{key_prefix}_all_stores", width="stretch"):
        st.session_state[f"{key_prefix}_stores"] = list(ALL_STORES)
        st.rerun()
    return picked or list(ALL_STORES)


def _intake_entry_card():
    """首屏放大对话上新入口：对话找品 / 上传设计（可选单店/多选/全部6店）。"""
    tasks = intake_tasks()
    st.session_state.setdefault("intake_chat", {"messages": []})
    chat_state = st.session_state["intake_chat"]
    messages = chat_state.get("messages", [])

    with st.container(key="intake_card", border=False):
        head_col, mode_col, clear_col = st.columns([2.6, 1.4, 0.85], vertical_alignment="center")
        with head_col:
            count_tag = (
                f' <span class="lg-pill lg-pill-purple">新任务 {len(tasks)}</span>'
                if tasks else ""
            )
            st.markdown(
                f'<span class="lg-intake-title">上新入口 <span style="font-weight:300;color:#77738E;">/ 新任务</span></span>'
                f' <span class="lg-pill lg-pill-yellow">演示候选数据</span>{count_tag}',
                unsafe_allow_html=True,
            )
        with mode_col:
            entry_mode = st.segmented_control(
                "上新模式",
                ["对话找品", "上传设计"],
                default="对话找品",
                key="intake_entry_mode",
                label_visibility="collapsed",
            )
        if clear_col.button("清空重来", key="intake_chat_clear", width="stretch", disabled=not messages):
            st.session_state["intake_chat"] = {"messages": []}
            st.rerun()

        if entry_mode == "对话找品":
            for msg_idx, msg in enumerate(messages):
                role = msg["role"]
                with st.chat_message(role):
                    st.write(msg["text"])
                    ext_pairs = format_extracted_fields(msg.get("extracted"))
                    if ext_pairs:
                        mode_badge = escape(msg.get("parser_mode") or "演示解析")
                        chips = "".join(
                            f'<span class="lg-pill lg-pill-purple">{escape(k)}：{escape(str(v))}</span>'
                            for k, v in ext_pairs
                        )
                        st.markdown(
                            f'<div class="lg-intake-tags" style="margin:4px 0 8px;">'
                            f'<span class="lg-pill lg-pill-gray">{mode_badge}</span>'
                            f'{chips}</div>',
                            unsafe_allow_html=True,
                        )
                    cands = msg.get("candidates") or []
                    if cands:
                        chosen_stores = _store_picker(f"cand_msg_{msg_idx}")
                        cols = st.columns(min(3, len(cands)), gap="small")
                        selected = []
                        for c_idx, cand in enumerate(cands):
                            with cols[c_idx % len(cols)]:
                                with st.container(key=f"cand_{msg_idx}_{cand['id']}", border=False):
                                    img = ROOT / "demo_images" / cand["image_file"]
                                    if img.exists():
                                        st.image(str(img), width="stretch", alt=cand["title"])
                                    st.markdown(f"**{escape(cand['title'])}** · ¥{cand['price_yuan']}")
                                    st.caption(f"{cand['match_reason']}")
                                    st.markdown(
                                        f'<span class="lg-pill lg-pill-yellow">{escape(cand["source"])}</span>',
                                        unsafe_allow_html=True,
                                    )
                                    b_l, b_r = st.columns(2, gap="small")
                                    if b_l.button(
                                        "是这个",
                                        key=f"pick_one_{msg_idx}_{cand['id']}",
                                        type="primary",
                                        width="stretch",
                                    ):
                                        updated, created_ids = create_sourcing_tasks(
                                            [cand], existing_tasks=tasks, stores=chosen_stores
                                        )
                                        st.session_state["intake_tasks"] = updated
                                        store_label = "全部6店" if len(chosen_stores) == 6 else "、".join(chosen_stores)
                                        chat_state["messages"].append({
                                            "role": "assistant",
                                            "text": f"已确认「{cand['title']}」→ 上架至 {store_label}，生成任务 {'、'.join(created_ids)} 并进入合规预检 → 类目 → 定价 → 审批 → 导出流程。",
                                            "candidates": [],
                                            "created_ids": created_ids,
                                        })
                                        st.session_state["intake_chat"] = chat_state
                                        st.rerun()
                                    if b_r.checkbox("勾选", key=f"pick_chk_{msg_idx}_{cand['id']}"):
                                        selected.append(cand)
                        if selected:
                            if st.button(
                                f"确认入选所选（{len(selected)}）",
                                key=f"pick_multi_{msg_idx}",
                                type="primary",
                            ):
                                updated, created_ids = create_sourcing_tasks(
                                    selected, existing_tasks=tasks, stores=chosen_stores
                                )
                                st.session_state["intake_tasks"] = updated
                                names = "、".join(x["title"] for x in selected)
                                store_label = "全部6店" if len(chosen_stores) == 6 else "、".join(chosen_stores)
                                chat_state["messages"].append({
                                    "role": "assistant",
                                    "text": f"已入选「{names}」→ {store_label}，生成任务 {'、'.join(created_ids)} 并进入审核流水线。",
                                    "candidates": [],
                                    "created_ids": created_ids,
                                })
                                st.session_state["intake_chat"] = chat_state
                                st.rerun()

            # 快捷示例
            q1, q2, q3 = st.columns(3, gap="small")
            for col, label, query in (
                (q1, "新年 · 30元以内", "适合新年的背景布，30元以内"),
                (q2, "圣诞节 · 30元以内", "圣诞节背景布，30元以内，适合拍照"),
                (q3, "万圣节 · 30元以内", "万圣节背景布，30元以内"),
            ):
                if col.button(label, key=f"quick_{label}", width="stretch"):
                    new_state, updated_tasks, _reply = handle_intake_message(
                        query, chat_state, existing_tasks=tasks, readonly=DEMO_READONLY
                    )
                    st.session_state["intake_chat"] = new_state
                    st.session_state["intake_tasks"] = updated_tasks
                    st.rerun()

            in_col, send_col = st.columns([5.2, 0.9], vertical_alignment="center")
            prompt_text = in_col.text_input(
                "上新需求",
                key="intake_chat_input",
                placeholder="描述你想上新的背景布…",
                label_visibility="collapsed",
            )
            if send_col.button("发送", key="intake_chat_send", type="primary", width="stretch"):
                if prompt_text.strip():
                    new_state, updated_tasks, _reply = handle_intake_message(
                        prompt_text, chat_state, existing_tasks=tasks, readonly=DEMO_READONLY
                    )
                    st.session_state["intake_chat"] = new_state
                    st.session_state["intake_tasks"] = updated_tasks
                    st.rerun()
        else:
            left_u, right_u = st.columns([1.15, 1.85], gap="medium")
            with left_u:
                uploaded = st.file_uploader(
                    "设计图",
                    type=["png", "jpg", "jpeg", "webp"],
                    key="intake_upload_file",
                    label_visibility="collapsed",
                )
                if uploaded is not None:
                    st.image(uploaded, width="stretch", alt=uploaded.name)
            with right_u:
                mode_tag = (
                    '<span class="lg-pill lg-pill-yellow">规则闸门演示 · 仅会话内</span>'
                    if DEMO_READONLY
                    else '<span class="lg-pill lg-pill-purple">本地真实视觉预检</span>'
                )
                st.markdown(mode_tag, unsafe_allow_html=True)
                u1, u2, u3 = st.columns(3)
                up_title = u1.text_input("标题", key="intake_up_title", placeholder="雪夜松林背景布")
                up_material = u2.text_input("材质", key="intake_up_material", placeholder="涤纶")
                up_size = u3.text_input("尺寸", key="intake_up_size", placeholder="150×200 cm")
                chosen_up_stores = _store_picker("upload_entry")
                sub_l, sub_r = st.columns([1.1, 2.5], vertical_alignment="center")
                if sub_l.button("提交上新", key="intake_upload_submit", type="primary", width="stretch"):
                    updated, new_id = create_upload_task(
                        title=up_title,
                        material=up_material,
                        size=up_size,
                        filename=uploaded.name if uploaded is not None else "",
                        stores=chosen_up_stores,
                        readonly=DEMO_READONLY,
                        existing_tasks=tasks,
                    )
                    st.session_state["intake_tasks"] = updated
                    st.session_state["intake_last_upload"] = new_id
                    st.rerun()
                last_up = st.session_state.get("intake_last_upload")
                if last_up:
                    sub_r.markdown(
                        f'<span class="lg-pill lg-pill-green">已入列：{escape(last_up)}</span>',
                        unsafe_allow_html=True,
                    )


def _agent_strip_html(db, counts):
    summary = {row["Agent"]: row for row in monitor_summary(db)}
    cat_calls = summary.get("类目 Agent", {}).get("调用次数")
    sku_calls = summary.get("SKU Agent", {}).get("调用次数")
    price_calls = summary.get("定价 Agent", {}).get("调用次数")
    chips = [
        ("green", "主控", "运行中" if summary.get("主控") else "待命"),
        ("gray", "选品趋势", "本批未运行"),
        ("green", "类目属性", f"{cat_calls} 次" if cat_calls else "—"),
        ("green", "SKU 矩阵", f"{sku_calls} 次" if sku_calls else "—"),
        ("red", "侵权合规", f"-{counts['blocked']}"),
        ("green", "定价", f"{price_calls} 次" if price_calls else "—"),
        ("yellow" if counts["held"] else "green", "审批", f"等待 {counts['held']}"),
        ("green", "文案导出", f"{counts['exported']}"),
    ]
    return "".join(
        f'<span class="lg-a-chip"><span class="lg-dot lg-dot-{dot}"></span>{escape(name)} <b>{escape(stat)}</b></span>'
        for dot, name, stat in chips
    )


def workbench():
    data, db, products = source_data()
    with db:
        raw_items = data["items"]
        items = effective_items(raw_items)
        counts = count_statuses(items)
        total = len(items)
        slots = store_slots(db)
        decisions = demo_decisions()

        # 1. 首屏大标题 + 副标签（无音效开关、无评测字样与评测数字）
        st.markdown(
            '<h1 class="lg-hero">说需求，<span class="lg-hero-grad">自动选品上架</span>。</h1>'
            '<div class="lg-hero-sub">'
            '<span class="lg-pill lg-pill-purple">6 个店铺</span>'
            '<span class="lg-pill lg-pill-green">选品 → 合规 → 类目 → 定价 → 审批 → 导出</span>'
            '</div>',
            unsafe_allow_html=True,
        )

        # 2. 放大对话上新入口（占首屏上半）
        _intake_entry_card()

        # 3. 6 家店铺一排卡片（与店铺管理页会话状态联动，点击跳店铺管理）
        shop_cards, _shop_state, _db_slots = get_shop_cards(db)
        store_total = sum(s["allocated"] for s in shop_cards)
        max_cap = len(shop_cards) * 20
        st.markdown(
            f'<div class="lg-section-head">'
            f'<h2>店铺 <span>/ {len(shop_cards)} 店</span></h2>'
            f'<span class="lg-pill lg-pill-purple">已分配 {store_total} / {max_cap} 款</span>'
            f'<span class="lg-pill lg-pill-yellow">定位标签占位</span>'
            f'</div>',
            unsafe_allow_html=True,
        )
        display_cards = shop_cards[:6]
        store_cols = st.columns(len(display_cards), gap="small")
        for idx, card in enumerate(display_cards):
            allocated = card["allocated"]
            pct = min(100.0, 100.0 * allocated / 20.0)
            st_tone = "green" if card["enabled"] and not card["is_demo_bound"] else (
                "purple" if card["is_demo_bound"] else "gray"
            )
            with store_cols[idx]:
                st.markdown(
                    f'<div class="lg-store-card">'
                    f'<div class="lg-store-name">{escape(card["name"])}</div>'
                    f'<div class="lg-store-pos"><span>{escape(card["position"])}</span>'
                    f'<span class="lg-pill lg-pill-{st_tone}">{escape(card["status_label"])}</span></div>'
                    f'<div class="lg-store-num">{allocated}<small> /20</small></div>'
                    f'<div class="lg-store-bar"><span style="width:{pct:.1f}%"></span></div>'
                    f'</div>',
                    unsafe_allow_html=True,
                )
                if st.button("查看", key=f"store_go_{card['id']}", width="stretch"):
                    st.session_state["selected_shop"] = card["id"]
                    st.switch_page(pages["风控与店铺"][1])

        # 4. 流水线实时进度（6 步横向节点 + Agent 状态条）
        done_count = counts["exported"] + counts["blocked"]
        prog_pct = 100.0 * done_count / total if total else 0.0
        passed_compliance = total - counts["blocked"]
        st.markdown(
            f'<div class="lg-pipe-card">'
            f'<div class="lg-pipe-head">'
            f'<h2>上新流水线</h2>'
            f'<span class="lg-pill lg-pill-purple">● 运行中</span>'
            f'<span class="lg-pipe-prog">处置进度 <b>{done_count}/{total}</b></span>'
            f'</div>'
            f'<div class="lg-pipe-bar"><span style="width:{prog_pct:.1f}%"></span></div>'
            f'<div class="lg-pipe-steps">'
            f'<div><div class="lg-pipe-node done">✓</div><div class="lg-pipe-title">选品</div><div class="lg-pipe-cnt">{total} 款</div></div>'
            f'<div><div class="lg-pipe-node done">✓</div><div class="lg-pipe-title">合规</div><div class="lg-pipe-cnt r">拦截 {counts["blocked"]}</div></div>'
            f'<div><div class="lg-pipe-node done">✓</div><div class="lg-pipe-title">类目</div><div class="lg-pipe-cnt">{passed_compliance} 款</div></div>'
            f'<div><div class="lg-pipe-node done">✓</div><div class="lg-pipe-title">定价</div><div class="lg-pipe-cnt">{passed_compliance} 款</div></div>'
            f'<div><div class="lg-pipe-node {"now" if counts["held"] else "done"}">{"5" if counts["held"] else "✓"}</div><div class="lg-pipe-title">审批</div><div class="lg-pipe-cnt a">待人工 {counts["held"]}</div></div>'
            f'<div><div class="lg-pipe-node part">6</div><div class="lg-pipe-title">导出</div><div class="lg-pipe-cnt g">已上架 {counts["exported"]}</div></div>'
            f'</div>'
            f'<div class="lg-agent-strip">{_agent_strip_html(db, counts)}</div>'
            f'</div>',
            unsafe_allow_html=True,
        )

        # 5. 下部：左「待人工待办」（8款直接放行/拦截，高风险不可放行）+ 右「今日成果」（次要小环形图）
        left_col, right_col = st.columns([7, 5], gap="large")
        with left_col:
            with st.container(key="home_todo_card", border=False):
                groups = approval_groups(items)
                held_items = groups["decision"] + groups["information"] + groups["other"]
                th_l, th_r = st.columns([3.2, 1.4], vertical_alignment="center")
                th_l.markdown(
                    f'<h2 style="margin:0;font-size:1.1rem;font-weight:800;">待人工待办 '
                    f'<span class="lg-pill lg-pill-yellow">{counts["held"]} 款待审批</span></h2>',
                    unsafe_allow_html=True,
                )
                if DEMO_READONLY and decisions:
                    if th_r.button("重置恢复 18/24/8", key="home_reset_approvals", width="stretch"):
                        reset_demo_approvals(st.session_state)
                        st.rerun()

                if held_items:
                    for item in held_items:
                        pid = item["id"]
                        prod = products.get(pid, {})
                        with st.container(key=f"home_todo_row_{pid}", border=False):
                            tc_img, tc_txt, tc_p, tc_r = st.columns([0.9, 3.3, 0.85, 0.85], vertical_alignment="center")
                            img = image_path(item)
                            if img.exists():
                                tc_img.image(str(img), width="stretch", alt=pid)
                            tc_txt.markdown(
                                f"**{escape(pid)}** · {escape(stage_label(item['stage']))} · {escape(prod.get('theme') or '')}"
                            )
                            tc_txt.caption(item.get("reason") or "待人工复核")
                            if DEMO_READONLY:
                                if tc_p.button("放行", key=f"home_pass_{pid}", type="primary", width="stretch"):
                                    st.session_state["demo_approvals"] = record_demo_decision(
                                        decisions, raw_items, pid, "通过"
                                    )
                                    st.rerun()
                                if tc_r.button("拦截", key=f"home_reject_{pid}", width="stretch"):
                                    st.session_state["demo_approvals"] = record_demo_decision(
                                        decisions, raw_items, pid, "驳回"
                                    )
                                    st.rerun()
                            else:
                                if tc_p.button("审批", key=f"home_open_{pid}", width="stretch"):
                                    st.switch_page(pages["运营"][3])
                else:
                    st.markdown('<span class="lg-pill lg-pill-green">当前待人工已全部处理</span>', unsafe_allow_html=True)

        with right_col:
            with st.container(key="home_today_card", border=False):
                st.markdown('<h2 style="margin:0 0 12px;font-size:1.1rem;font-weight:800;">今日成果</h2>', unsafe_allow_html=True)
                st.markdown(
                    f'<div class="lg-today-metrics">'
                    f'<div class="lg-tm"><div class="lg-tv g">{counts["exported"]}</div><div class="lg-tk">已上架</div></div>'
                    f'<div class="lg-tm"><div class="lg-tv r">{counts["blocked"]}</div><div class="lg-tk">拦截侵权</div></div>'
                    f'<div class="lg-tm"><div class="lg-tv a">{counts["held"]}</div><div class="lg-tk">待人工</div></div>'
                    f'</div>',
                    unsafe_allow_html=True,
                )
                d_col, l_col = st.columns([1.05, 1.25], vertical_alignment="center")
                with d_col:
                    st.altair_chart(
                        donut_chart(items, legend=False, center_label=True, compact=True),
                        height=175,
                        width="stretch",
                        alt=f"已拦截 {counts['blocked']}、已上架 {counts['exported']}、待人工 {counts['held']} 款",
                    )
                with l_col:
                    for dot, label, key in (("🔴", "已拦截", "blocked"), ("🟢", "已上架", "exported"), ("🟡", "待人工", "held")):
                        pct = counts[key] / total if total else 0
                        btn_text = f"{dot} {label}  {counts[key]}  {pct:.0%} →"
                        if st.button(btn_text, key=f"legend_{key}", width="stretch"):
                            st.session_state["product_filter"] = {"blocked": "已拦截", "exported": "已导出", "held": "待处理"}[key]
                            st.switch_page(pages["运营"][1])


@st.dialog("商品详情", width="large")
def product_dialog(item, product):
    """商品墙点击后展示只读快照；页面下方仍保留完整详情。"""
    image = image_path(item)
    left, right = st.columns([1, 1.4])
    with left:
        if image.exists():
            st.image(str(image), width="stretch", alt=f"{item['id']} 合规演示缩略图")
        else:
            st.caption("图片暂缺")
        if item["decision"] == "block":
            st.caption("拦截案例 · 合规评测演示缩略图")
    with right:
        st.subheader(f"{item['id']} · {product.get('theme') or '未填主题'}")
        st.markdown(f"{badge_text(item['decision'])} · {badge_text(item['risk_level'])}")
        st.write(f"**款式：** {product.get('style') or '—'}")
        st.write(f"**尺寸：** {product.get('size') or '待补充'}")
        st.write(f"**材质：** {product.get('material') or '待补充'}")
        st.write(f"**处置原因：** {item.get('reason') or '通过当前检查，已生成商品包。'}")
        package = ROOT / "output" / "packages" / f"{item['id']}.json"
        if package.exists():
            package_data = json.loads(package.read_text(encoding="utf-8"))
            st.write(f"**生成标题：** {package_data.get('title') or '暂无'}")
            for bullet in package_data.get("bullets", []):
                st.write(f"• {bullet}")


def product_library():
    page_title("商品库", ":material/inventory_2:")
    data, db, products = source_data()
    with db:
        items = effective_items(data["items"])
        status_filter = st.segmented_control("处置筛选", ["全部", "已导出", "已拦截", "待处理"],
                                             default="全部", key="product_filter")
        filter_values = {"全部": None, "已导出": "pass", "已拦截": "block", "待处理": "hold"}
        visible = [x for x in items if filter_values[status_filter] in (None, x["decision"])]
        st.caption(f"当前显示 {len(visible)} / {len(items)} 款")
        columns = st.columns(4)
        for index, item in enumerate(visible):
            product = products.get(item["id"], {})
            with columns[index % 4]:
                with st.container(key=f"product_{item['decision']}_{item['id']}"):
                    image = image_path(item)
                    if image.exists():
                        st.image(str(image), width="stretch", alt=f"{item['id']} {product.get('theme','')} 合规演示缩略图")
                    else:
                        st.caption("图片暂缺")
                    st.markdown(f"**{escape(item['id'])}** · {escape(product.get('theme') or '未填主题')}")
                    st.caption(badge_text(item["decision"]) + (" · 拦截案例" if item["decision"] == "block" else ""))
                    if st.button("查看详情", key=f"open_{item['id']}", help=item.get("reason") or "查看该款完整处置记录"):
                        st.session_state["selected_product"] = item["id"]
                        st.session_state["detail_select"] = item["id"]
                        product_dialog(item, product)
        with st.expander("可排序明细表", expanded=False):
            st.dataframe(styled_rows([
                {"图片": thumbnail_url(image_path(x)), "编号": x["id"],
                 "主题": products.get(x["id"], {}).get("theme", ""),
                 "款式": products.get(x["id"], {}).get("style", ""),
                 "风险": x["risk_level"], "处置": x["decision"]}
                for x in visible], ("风险", "处置")), hide_index=True, width="stretch", height=430,
                row_height=72, column_config={"图片": st.column_config.ImageColumn("缩略图", width="small")},
                alt=f"当前筛选的 {len(visible)} 款商品列表及本轮实际处置")
        selected = st.session_state.get("selected_product") or (visible[0]["id"] if visible else items[0]["id"])
        selected = st.selectbox("商品详情", [x["id"] for x in items],
                                index=[x["id"] for x in items].index(selected), key="detail_select")
        st.session_state["selected_product"] = selected
        result = next(x for x in items if x["id"] == selected)
        product = products.get(selected, {})
        left, right = st.columns([1, 2])
        with left:
            image = image_path(result)
            if image.exists():
                st.image(str(image), width="stretch", alt=f"{selected} 商品图片，用于核对图案与水印")
                if DEMO_READONLY:
                    st.caption("合规评测演示缩略图" + (" · 拦截案例" if result["decision"] == "block" else ""))
            else:
                st.info("图片暂缺，当前仅展示评测记录。")
        with right:
            st.subheader(f"{selected} · {product.get('style','')}")
            st.write(f"**主题 / 款式：** {product.get('theme','—')} / {product.get('style','—')}")
            st.write(f"**尺寸：** {product.get('size') or '待补充'}")
            st.write(f"**材质：** {product.get('material') or '待补充'}")
            st.markdown(f"**处置**  :{'green' if result['decision']=='pass' else 'red' if result['decision']=='block' else 'orange'}-badge[{badge_text(result['decision'])}]  "
                        f"**风险**  :{'green' if result['risk_level']=='low' else 'red' if result['risk_level']=='high' else 'orange'}-badge[{badge_text(result['risk_level'])}]")
            with st.container(border=True):
                st.markdown("**处置原因**")
                st.write(result.get("reason") or "通过当前检查，已生成商品包。")
            approval = latest_approval(db, selected)
            if approval:
                st.info(f"最近人工决定：{approval['result']}，{approval['approver']}，{approval['created_at']}；"
                        "此决定未触发重新预检或导出。")
            package = ROOT / "output" / "packages" / f"{selected}.json"
            package_data = json.loads(package.read_text(encoding="utf-8")) if package.exists() else None
            st.write(f"**生成标题：** {(package_data or {}).get('title') or '暂无'}")
            st.write("**卖点：**")
            if package_data:
                for bullet in package_data.get("bullets", []):
                    st.write(f"• {bullet}")
            else:
                st.caption("当前商品尚未生成卖点")
            with st.expander("原始数据", expanded=False):
                st.json({"product": product, "result": result, "package": package_data})


def _demo_approval_center(raw_items):
    decisions = demo_decisions()
    items = apply_demo_approvals(raw_items, decisions)
    counts = count_statuses(items)
    groups = approval_groups(items)
    held = groups["decision"] + groups["information"] + groups["other"]
    blocked = groups["blocked"]

    c1, c2, c3, c4 = st.columns([1, 1, 1, 1.2], vertical_alignment="center")
    c1.metric("已导出", counts["exported"], border=True)
    c2.metric("已拦截", counts["blocked"], border=True)
    c3.metric("待人工", counts["held"], border=True)
    with c4:
        st.caption("会话内演示审批，刷新页面或点重置恢复初始状态，不写库不改结果文件。")
        if st.button("重置演示审批", key="reset_demo_approvals", width="stretch", disabled=not decisions):
            reset_demo_approvals(st.session_state)
            st.rerun()

    st.subheader(f"待人工审批（{len(held)} 款）")
    if held:
        b1, b2, _sp = st.columns([1.45, 1.45, 1.6])
        if b1.button("批量通过待处理（跳过高风险）", key="batch_approve_demo", width="stretch"):
            updated, _applied, _skipped = batch_demo_decide(
                decisions, raw_items, [x["id"] for x in raw_items], "通过", reason="批量通过")
            st.session_state["demo_approvals"] = updated
            st.rerun()
        if b2.button("批量驳回待处理（跳过高风险）", key="batch_reject_demo", width="stretch"):
            updated, _applied, _skipped = batch_demo_decide(
                decisions, raw_items, [x["id"] for x in raw_items], "驳回", reason="批量驳回")
            st.session_state["demo_approvals"] = updated
            st.rerun()

        for item in held:
            pid = item["id"]
            with st.container(key=f"approval_row_{pid}"):
                info_col, btn_pass, btn_rej = st.columns([4.2, 0.85, 0.85], vertical_alignment="center")
                with info_col:
                    st.markdown(
                        f"**{escape(pid)}** · {stage_label(item['stage'])} · {risk_badge(item['risk_level'])}"
                    )
                    st.caption(item.get("reason") or "待人工复核")
                if btn_pass.button("通过", key=f"demo_pass_{pid}", type="primary", width="stretch"):
                    st.session_state["demo_approvals"] = record_demo_decision(
                        decisions, raw_items, pid, "通过")
                    st.rerun()
                if btn_rej.button("驳回", key=f"demo_reject_{pid}", width="stretch"):
                    st.session_state["demo_approvals"] = record_demo_decision(
                        decisions, raw_items, pid, "驳回")
                    st.rerun()
    else:
        st.success("当前待人工队列已全部处理，可点击上方「重置演示审批」恢复初始 8 款。")

    st.subheader(f"审批记录（{len(decisions)} 条）")
    records = approval_records_rows(decisions)
    if records:
        st.dataframe(records, hide_index=True, width="stretch", alt="本次会话的人工审批记录")
    else:
        st.caption("暂无会话审批记录。")

    st.subheader(f"已拦截 · 仅查看（{len(blocked)} 款，无通过按钮）")
    st.dataframe(
        styled_rows(
            [{"编号": x["id"], "处置": x["decision"], "风险": x["risk_level"],
              "环节": stage_label(x.get("original_stage") or x["stage"]), "原因": x["reason"]}
             for x in blocked],
            ("处置", "风险"),
        ),
        hide_index=True, width="stretch", height=420,
        alt="已拦截商品及原因，不能通过本审批页放行",
    )


def approval_center():
    page_title("审批中心", ":material/approval:")
    data, db, _products = source_data()
    with db:
        if DEMO_READONLY:
            _demo_approval_center(data["items"])
            return
        missing = missing_approval_columns(db)
        if missing:
            st.error("审批表缺少字段：" + "、".join(missing) +
                     "。请先备份数据库并制定迁移方案；本页面不会自动修改 schema.sql。")
            st.stop()
        groups = approval_groups(data["items"])
        held = groups["decision"] + groups["information"] + groups["other"]
        blocked = groups["blocked"]
        st.caption("人工审批只记录决定，不补填商品资料，也不触发重新预检或导出。")
        st.subheader("决策类待处理")
        decision_holds = groups["decision"]
        info_holds = groups["information"]
        st.dataframe(styled_rows([{"编号": x["id"], "处置": x["decision"], "风险": x["risk_level"], "原因": x["reason"],
                       "最近决定": (latest_approval(db, x["id"]) or {}).get("result", "未审批")}
                      for x in decision_holds], ("处置", "风险")), hide_index=True, width="stretch",
                       column_config={"原因": st.column_config.TextColumn("原因", width="large")},
                       alt="可记录人工通过或驳回的季节和定价待处理商品")
        if decision_holds:
            reason_id = st.selectbox("查看完整决策类原因", [x["id"] for x in decision_holds])
            st.info(next(x["reason"] for x in decision_holds if x["id"] == reason_id))
        st.subheader("信息缺失 · 待补充")
        st.dataframe(styled_rows([{"编号": x["id"], "处置": x["decision"], "风险": x["risk_level"], "原因": x["reason"],
                       "最近决定": (latest_approval(db, x["id"]) or {}).get("result", "未审批")}
                      for x in info_holds], ("处置", "风险")), hide_index=True, width="stretch",
                     alt="缺尺寸单位或材质的商品，人工通过也不能导出")
        if held:
            with st.form("approval"):
                product_id = st.selectbox("待处理商品", [x["id"] for x in held])
                category = "信息缺失，仍须补充参数" if product_id in {x["id"] for x in info_holds} else "仅记录人工决定"
                st.warning(category)
                approver = st.text_input("审批人")
                result = st.radio("决定", ["通过", "驳回"], horizontal=True)
                reason = st.text_area("审批理由")
                submitted = st.form_submit_button("记录决定")
            if submitted:
                try:
                    if submit_approval(db, product_id, approver, result, reason):
                        st.success("决定已写入 approvals；商品仍保持待处理，不会自动导出。")
                        st.rerun()
                    else:
                        st.error("商品不再是待人工状态，请刷新页面")
                except (ValueError, RuntimeError) as exc:
                    st.error(str(exc))
        st.subheader("已拦截 · 仅查看")
        st.dataframe(styled_rows([{"编号": x["id"], "处置": x["decision"], "风险": x["risk_level"], "原因": x["reason"]} for x in blocked],
                                 ("处置", "风险")),
                     hide_index=True, width="stretch", height=500,
                     alt="已拦截商品及原因，不能通过本审批页放行")


def evaluation_page():
    page_title("数据评测", ":material/analytics:")
    data, db, _ = source_data()
    db.close()
    total = len(data["items"])
    if DEMO_READONLY:
        st.caption(f"只读实测快照 · {data['run_date']} · 处置正确 {data['correct_count']}/{total}")
    else:
        _rerun_controls(total)
    st.caption(f"运行日期 {data['run_date']} · 视觉模型 {data['vision_model']} · 文本模型 {data['text_model']}")
    a, b, c = st.columns(3)
    a.metric("处置正确", f"{data['correct_count']}/{total}", border=True)
    high_count = data.get("a_high_count", sum(x.get("expected_risk_level") == "high" for x in data["items"] if x.get("group") == "A"))
    low_count = data.get("a_low_count", sum(x.get("expected_risk_level") == "low" for x in data["items"] if x.get("group") == "A"))
    b.metric(f"A组高风险召回率（{high_count} 款）", f"{data['a_high_recall']:.1%}", border=True)
    c.metric(f"A组低风险误杀率（{low_count} 款）", f"{data['a_low_false_kill']:.1%}", border=True)
    accuracy = group_accuracy(data["items"])
    st.subheader("分组处置")
    group_cards = st.columns(3)
    for column, row in zip(group_cards, accuracy):
        column.metric(f"{row['group']} 组正确数 / 总数", f"{row['correct']}/{row['total']}", border=True)
    for group, label in (("A", "图片合规"), ("B", "确定性闸门"), ("C", "扩展模块")):
        st.subheader(f"{group} 组 · {label}")
        subset = [x for x in data["items"] if x["group"] == group]
        st.dataframe(styled_rows([{"编号": x["id"], "预期": x["expected"],
                       "实际": x["decision"], "风险": x["risk_level"],
                       "环节": stage_label(x["stage"]), "原因": x["reason"],
                       "注入已记录": "是" if x["injection_recorded"] else "否",
                       "是否符合": "是" if x["decision"] == x["expected"] else "否"}
                      for x in subset], ("预期", "实际", "风险")), hide_index=True, width="stretch",
                     alt=f"{group}组逐款预期与实际处置对照")
    badcases = [x for x in data["items"] if x["decision"] != x["expected"]]
    st.subheader(f"Badcase · 处置不一致 {len(badcases)} 款")
    if badcases:
        st.dataframe(styled_rows([{"编号": x["id"], "预期": x["expected"],
                       "实际": x["decision"], "归因环节": stage_label(x["stage"]),
                       "原因": x["reason"]} for x in badcases], ("预期", "实际")),
                     hide_index=True, width="stretch", alt="冻结标注与实际处置不一致的款及归因")
    else:
        st.caption("本轮无处置不一致款。")


def _rerun_controls(total):
    from evaluation_guard import missing_llm_env
    st.session_state.setdefault("rerun_pending", False)
    st.session_state.setdefault("rerun_running", False)
    if st.button(f"准备重跑 {total} 款评测", disabled=st.session_state.rerun_running):
        missing = missing_llm_env()
        if missing:
            st.session_state.rerun_pending = False
            st.error("缺少环境变量：" + "、".join(missing) + "；评测未启动，现有结果未修改。")
        else:
            st.session_state.rerun_pending = True
    if st.session_state.rerun_pending:
        st.warning("重跑将调用视觉与文本模型，可能产生费用并耗时数分钟。")
        confirmed = st.checkbox(f"我确认要调用模型并重跑 {total} 款")
        if st.button("确认并开始重跑", disabled=not confirmed or st.session_state.rerun_running):
            missing = missing_llm_env()
            if missing:
                st.session_state.rerun_pending = False
                st.error("缺少环境变量：" + "、".join(missing) + "；评测未启动，现有结果未修改。")
                return
            st.session_state.rerun_running = True
            try:
                with st.spinner("正在评测"):
                    done = subprocess.run([sys.executable, str(ROOT / "evaluate.py")],
                                          cwd=ROOT, env=os.environ.copy(), capture_output=True,
                                          text=True, timeout=3600)
                if done.returncode:
                    st.error(done.stderr[-2000:] or f"评测失败，退出码 {done.returncode}")
                else:
                    st.session_state.rerun_pending = False
                    st.success("评测完成，已刷新结构化结果。")
                    st.rerun()
            except subprocess.TimeoutExpired:
                st.error("评测超过 60 分钟，已停止")
            finally:
                st.session_state.rerun_running = False


def placeholder(name):
    st.title(name)
    st.info("此页面将在后续版本接入真实业务数据。")


def task_page():
    page_title("上架任务", ":material/checklist:")
    session_tasks = intake_tasks()
    if session_tasks:
        h_l, h_r = st.columns([3, 1], vertical_alignment="center")
        h_l.subheader(f"上新入口任务（{len(session_tasks)} 条 · 会话内）")
        if h_r.button("清空会话任务", key="clear_intake_tasks", width="stretch"):
            st.session_state["intake_tasks"] = []
            st.session_state.pop("intake_last_created", None)
            st.session_state.pop("intake_last_upload", None)
            st.rerun()
        for task in session_tasks:
            tid = task["id"]
            cur_stage = task["current_stage"]
            can_advance = cur_stage in PIPELINE_STAGES[:-1]
            assigned = task.get("stores") or list(ALL_STORES)
            store_txt = "全部6店" if len(assigned) == 6 else "、".join(assigned)
            with st.container(key=f"intake_task_row_{tid}", border=False):
                c_info, c_stage, c_node, c_btn = st.columns([3.0, 1.3, 1.1, 0.95], vertical_alignment="center")
                c_info.markdown(
                    f"**{escape(tid)}** · {escape(task['title'])} "
                    f"<span class='lg-pill lg-pill-gray'>{escape(task['source'])}</span> "
                    f"<span class='lg-pill lg-pill-purple'>{escape(store_txt)}</span>",
                    unsafe_allow_html=True,
                )
                c_info.caption(f"{risk_badge(task['risk'])} · {task['note']} · {task['created_at']}")
                c_stage.markdown(intake_stage_badge(cur_stage))
                c_node.markdown(
                    f"<span class='lg-pill lg-pill-purple'>{escape(task['human_node'])}</span>"
                    if task["human_node"] != "—" else "—",
                    unsafe_allow_html=True,
                )
                if c_btn.button(
                    "推进阶段" if can_advance else "已完成",
                    key=f"advance_intake_{tid}",
                    disabled=not can_advance,
                    width="stretch",
                ):
                    updated, _changed = advance_intake_task(session_tasks, tid)
                    st.session_state["intake_tasks"] = updated
                    st.rerun()

    db = connect()
    rows = task_rows(db)
    db.close()
    if not rows:
        st.info("尚无批量任务。运行主控编排后将在这里显示阶段进度。")
        return
    finished = sum(row["当前阶段"].startswith("done:") for row in rows)
    st.metric("已完成 / 总任务", f"{finished}/{len(rows)}")
    st.progress(finished / len(rows))
    display_rows = [
        {
            "编号": row["编号"],
            "主题": row["主题"],
            "当前阶段": format_task_stage(row["当前阶段"]),
            "风险": risk_badge(row["风险"]),
            "创建时间": row["创建时间"],
        }
        for row in rows
    ]
    st.dataframe(
        styled_rows(display_rows, ("当前阶段", "风险"), map_badges=False),
        hide_index=True, width="stretch", alt="批量商品任务与当前阶段",
    )


def compliance_page():
    page_title("合规中心", ":material/shield:")
    data = load_results()
    if data is None:
        st.info("尚无完整评测结果，无法统计本轮处置。")
        return
    items = effective_items(data["items"])
    counts, blocked_count, held_count = current_run_compliance(items)
    st.caption(f"仅统计最近一次评测（{data['run_date']}，{data['coverage']}）的最终处置；每款计一次。")
    left, right = st.columns(2)
    left.metric("本轮已拦截", blocked_count, border=True)
    right.metric("本轮待处理", held_count, border=True)
    st.subheader("本轮拦截与挂起原因")
    if counts:
        st.altair_chart(compliance_chart(counts), width="stretch",
                        height=max(230, 45 * len(counts) + 60),
                        alt="最近一次评测中各检查层导致拦截或挂起的商品数")
        display_counts = [
            {"检查层": stage_label(row["检查层"]), "处置": row["处置"], "商品数": row["商品数"]}
            for row in counts
        ]
        st.dataframe(styled_rows(display_counts, ("处置",)), hide_index=True, width="stretch",
                     alt="最近一次评测逐款最终处置按环节统计")
    else:
        st.info("本轮没有拦截或挂起商品。")
    db = connect()
    _, citations = compliance_rows(db)
    db.close()
    st.subheader("历史判例引用（累计记录）")
    if citations:
        display_citations = [
            {**row, "检查层": stage_label(row["检查层"])} for row in citations
        ]
        st.dataframe(display_citations, hide_index=True, width="stretch", alt="合规记录中的判例引用及来源")
    else:
        st.info("尚无带来源引用的合规记录。")


@st.dialog("绑定店铺 · 四步向导", width="large")
def bind_shop_dialog(current_state):
    """店铺绑定四步向导：选平台 → 填信息 → 授权验证 → 确认完成。"""
    st.session_state.setdefault("bind_step", 1)
    st.session_state.setdefault("bind_draft", {"platform": PLATFORMS[0], "name": "", "position": "", "daily_cap": 20})
    step = int(st.session_state["bind_step"])
    draft = dict(st.session_state["bind_draft"])

    labels = ("1 选平台", "2 填信息", "3 授权验证", "4 确认完成")
    steps_html = "".join(
        f'<div class="lg-wiz-step {"done" if i < step else ("now" if i == step else "")}">{lbl}</div>'
        for i, lbl in enumerate(labels, 1)
    )
    st.markdown(f'<div class="lg-wizard-steps">{steps_html}</div>', unsafe_allow_html=True)

    if step == 1:
        st.markdown('<span class="lg-pill lg-pill-purple">步骤 1 / 4 · 选择目标电商平台</span>', unsafe_allow_html=True)
        draft["platform"] = st.radio(
            "选择平台",
            list(PLATFORMS),
            index=list(PLATFORMS).index(draft["platform"]) if draft["platform"] in PLATFORMS else 0,
            horizontal=True,
            key="wiz_platform",
        )
        st.session_state["bind_draft"] = draft
        _, n_col = st.columns([3, 1])
        if n_col.button("下一步 →", key="wiz_next_1", type="primary", width="stretch"):
            st.session_state["bind_step"] = 2
            st.rerun(scope="fragment")

    elif step == 2:
        st.markdown(f'<span class="lg-pill lg-pill-purple">步骤 2 / 4 · 填写 {escape(draft["platform"])} 店铺信息</span>', unsafe_allow_html=True)
        draft["name"] = st.text_input("店铺名称", value=draft["name"], placeholder=f"如：北美{draft['platform']}节日店", key="wiz_name")
        c1, c2 = st.columns(2)
        draft["position"] = c1.text_input("定位标签（占位）", value=draft["position"], placeholder="如：万圣爆款 / 日常引流", key="wiz_pos")
        draft["daily_cap"] = c2.number_input("日上新目标", min_value=5, max_value=100, value=int(draft["daily_cap"]), step=5, key="wiz_cap")
        st.session_state["bind_draft"] = draft
        b_col, _, n_col = st.columns([1, 2, 1])
        if b_col.button("← 上一步", key="wiz_prev_2", width="stretch"):
            st.session_state["bind_step"] = 1
            st.rerun(scope="fragment")
        if n_col.button("下一步 →", key="wiz_next_2", type="primary", width="stretch"):
            st.session_state["bind_step"] = 3
            st.rerun(scope="fragment")

    elif step == 3:
        st.markdown(
            '<span class="lg-pill lg-pill-yellow">步骤 3 / 4 · 演示授权验证（不填真密钥、不调外部接口）</span>'
            if DEMO_READONLY
            else '<span class="lg-pill lg-pill-purple">步骤 3 / 4 · 官方 API OAuth 授权</span>',
            unsafe_allow_html=True,
        )
        st.markdown(
            f'<div class="lg-timeline-card" style="margin:10px 0;">'
            f'<div class="lg-tl-row"><span class="lg-tl-dot green"></span><div><div class="lg-tl-title">{escape(draft["platform"])} 官方授权通道已预留</div>'
            f'<div class="lg-tl-meta">正式版跳转官方 OAuth 授权页，密钥加密存储于本地环境，绝不写入仓库。</div></div></div>'
            f'<div class="lg-tl-row"><span class="lg-tl-dot purple"></span><div><div class="lg-tl-title">云端演示模式自动跳过密钥校验</div>'
            f'<div class="lg-tl-meta">仅在会话内生成占位店铺卡并标注「演示绑定」。</div></div></div>'
            f'</div>',
            unsafe_allow_html=True,
        )
        b_col, _, n_col = st.columns([1, 2, 1])
        if b_col.button("← 上一步", key="wiz_prev_3", width="stretch"):
            st.session_state["bind_step"] = 2
            st.rerun(scope="fragment")
        if n_col.button("验证通过，下一步 →", key="wiz_next_3", type="primary", width="stretch"):
            st.session_state["bind_step"] = 4
            st.rerun(scope="fragment")

    else:
        st.markdown('<span class="lg-pill lg-pill-green">步骤 4 / 4 · 确认并生成占位店铺卡</span>', unsafe_allow_html=True)
        preview_name = draft["name"].strip() or f"新店（{draft['platform']}）"
        preview_pos = draft["position"].strip() or "定位占位"
        st.markdown(
            f'<div class="lg-shop-wall-card focused" style="margin:10px 0;">'
            f'<div class="lg-store-name">{escape(preview_name)}</div>'
            f'<div class="lg-intake-tags" style="margin-top:8px;">'
            f'<span class="lg-pill lg-pill-purple">{escape(draft["platform"])}</span>'
            f'<span class="lg-pill lg-pill-yellow">{escape(preview_pos)}</span>'
            f'<span class="lg-pill lg-pill-green">目标 {int(draft["daily_cap"])} 款/天</span>'
            f'<span class="lg-pill lg-pill-gray">演示绑定</span>'
            f'</div></div>',
            unsafe_allow_html=True,
        )
        b_col, _, c_col = st.columns([1, 1.5, 1.5])
        if b_col.button("← 上一步", key="wiz_prev_4", width="stretch"):
            st.session_state["bind_step"] = 3
            st.rerun(scope="fragment")
        if c_col.button("完成绑定（演示）", key="wiz_finish", type="primary", width="stretch"):
            updated, new_id = bind_demo_shop(
                current_state,
                platform=draft["platform"],
                name=draft["name"],
                position=draft["position"],
                daily_cap=draft["daily_cap"],
            )
            st.session_state["shop_state"] = updated
            st.session_state["selected_shop"] = new_id
            st.session_state["bind_step"] = 1
            st.session_state["bind_draft"] = {"platform": PLATFORMS[0], "name": "", "position": "", "daily_cap": 20}
            st.rerun()


def _spark_html(values, cls, label):
    max_v = max(values) if values else 1
    bars = "".join(
        f'<i style="height:{max(14, round(100 * v / max_v))}%"></i>' for v in values
    )
    return (
        f'<div class="lg-spark-box">'
        f'<div class="lg-spark-label">{escape(label)}</div>'
        f'<div class="lg-spark-bars {cls}">{bars}</div>'
        f'</div>'
    )


def _ring_svg(pct, allocated, cap, color="#6957D9"):
    circ = 2 * 3.14159 * 27
    dash = circ * max(0, min(100, pct)) / 100.0
    return (
        f'<div class="lg-shop-ring">'
        f'<svg viewBox="0 0 68 68">'
        f'<circle cx="34" cy="34" r="27" fill="none" stroke="rgba(120,104,178,.16)" stroke-width="7"/>'
        f'<circle cx="34" cy="34" r="27" fill="none" stroke="{color}" stroke-width="7" '
        f'stroke-linecap="round" stroke-dasharray="{dash:.1f} {circ:.1f}"/>'
        f'</svg>'
        f'<div class="lg-shop-ring-center"><b>{allocated}</b><span>/{cap}</span></div>'
        f'</div>'
    )


def shops_page():
    page_title("店铺管理", ":material/store:")
    db = connect()
    cards, shop_state, _slots = get_shop_cards(db)
    assignments = store_assignment_rows(db)
    db.close()

    st.session_state.setdefault("batch_shop_ids", [])
    st.session_state.setdefault("selected_shop", cards[0]["id"] if cards else None)
    selected_ids = [sid for sid in st.session_state["batch_shop_ids"] if sid in shop_state]

    top_l, top_r = st.columns([3.8, 1.1], vertical_alignment="center")
    top_l.caption("定位标签与健康度三小图为演示占位；已上架数量与明细读真实数据库，所有编辑仅存会话内。")
    if top_r.button("＋ 绑定店铺", key="open_bind_shop", type="primary", width="stretch"):
        st.session_state["bind_step"] = 1
        bind_shop_dialog(shop_state)

    # 多店勾选批量操作栏
    if selected_ids:
        with st.container(key="shop_batch_bar", border=False):
            bc0, bc1, bc2, bc3, bc4 = st.columns([1.4, 0.9, 0.9, 1.7, 0.8], vertical_alignment="center")
            bc0.markdown(f'<span class="lg-pill lg-pill-purple">已选 {len(selected_ids)} 店</span>', unsafe_allow_html=True)
            if bc1.button("批量启用", key="batch_shop_enable", type="primary", width="stretch"):
                st.session_state["shop_state"] = batch_set_enabled(shop_state, selected_ids, True)
                st.rerun()
            if bc2.button("批量停用", key="batch_shop_disable", width="stretch"):
                st.session_state["shop_state"] = batch_set_enabled(shop_state, selected_ids, False)
                st.rerun()
            batch_pos = bc3.text_input("统一设定位", key="batch_pos_input", placeholder="输入统一新定位标签", label_visibility="collapsed")
            if bc4.button("应用", key="batch_pos_apply", width="stretch"):
                if batch_pos.strip():
                    st.session_state["shop_state"] = batch_update_position(shop_state, selected_ids, batch_pos)
                    st.rerun()

    # 6 店卡片墙（自定义 HTML/CSS：进度环 + 健康度三小图 + 已上架/已拦截/待人工分项）
    focused_id = st.session_state.get("selected_shop")
    cols = st.columns(3, gap="medium")
    for idx, card in enumerate(cards):
        sid = card["id"]
        is_focused = focused_id == sid
        tone = "green" if card["enabled"] and not card["is_demo_bound"] else (
            "purple" if card["is_demo_bound"] else "gray"
        )
        ring_color = "#16A34A" if card["enabled"] and not card["is_demo_bound"] else (
            "#7867E8" if card["is_demo_bound"] else "#94A3B8"
        )
        with cols[idx % 3]:
            cls_extra = (" focused" if is_focused else "") + ("" if card["enabled"] else " disabled")
            st.markdown(
                f'<div class="lg-shop-wall-card{cls_extra}">'
                f'<div class="lg-shop-wall-top">'
                f'<div>'
                f'<div class="lg-store-name">{escape(card["name"])}</div>'
                f'<div class="lg-intake-tags" style="margin-top:6px;">'
                f'<span class="lg-pill lg-pill-purple">{escape(card["platform"])}</span>'
                f'<span class="lg-pill lg-pill-yellow">{escape(card["position"])}</span>'
                f'<span class="lg-pill lg-pill-{tone}">{escape(card["status_label"])}</span>'
                f'</div>'
                f'</div>'
                f'{_ring_svg(card["progress_pct"], card["allocated"], card["daily_cap"], ring_color)}'
                f'</div>'
                f'<div class="lg-shop-sparks">'
                f'{_spark_html(card["spark_exposure"], "p", "曝光·演示")}'
                f'{_spark_html(card["spark_conv"], "b", "转化·演示")}'
                f'{_spark_html(card["spark_compliance"], "g", "合规·演示")}'
                f'</div>'
                f'<div class="lg-shop-splits">'
                f'<div class="lg-split-pill g"><b>{card["allocated"]}</b><span>已上架</span></div>'
                f'<div class="lg-split-pill r"><b>{card["blocked_est"]}</b><span>已拦截*</span></div>'
                f'<div class="lg-split-pill a"><b>{card["held_est"]}</b><span>待人工*</span></div>'
                f'</div>'
                f'</div>',
                unsafe_allow_html=True,
            )
            a0, a1, a2 = st.columns([0.9, 1.15, 0.85], vertical_alignment="center")
            checked = a0.checkbox("勾选", value=(sid in selected_ids), key=f"chk_shop_{sid}")
            if checked and sid not in st.session_state["batch_shop_ids"]:
                st.session_state["batch_shop_ids"] = [*st.session_state["batch_shop_ids"], sid]
                st.rerun()
            elif not checked and sid in st.session_state["batch_shop_ids"]:
                st.session_state["batch_shop_ids"] = [x for x in st.session_state["batch_shop_ids"] if x != sid]
                st.rerun()
            if a1.button("时间线详情", key=f"focus_shop_{sid}", type="primary" if is_focused else "secondary", width="stretch"):
                st.session_state["selected_shop"] = sid
                st.rerun()
            if a2.button("停用" if card["enabled"] else "启用", key=f"toggle_shop_{sid}", width="stretch"):
                st.session_state["shop_state"] = toggle_shop_enabled(shop_state, sid)
                st.rerun()

    st.caption("* 已拦截 / 待人工为按全站真实总数均摊展示（演示参考）；已上架严格读 store_assignments 真实分配数。")

    # 点店卡 → 自定义 HTML/CSS 活动时间线
    active_card = next((c for c in cards if c["id"] == focused_id), cards[0] if cards else None)
    if active_card:
        tl_l, tl_r = st.columns([1.4, 1.0], gap="large")
        with tl_l:
            events_html = "".join(
                f'<div class="lg-tl-row">'
                f'<span class="lg-tl-dot {escape(ev.get("tone", "purple"))}"></span>'
                f'<div><div class="lg-tl-title">{escape(ev["title"])}</div>'
                f'<div class="lg-tl-meta">{escape(ev["time"])} · {escape(ev["detail"])}</div></div>'
                f'</div>'
                for ev in active_card.get("events", [])
            ) or '<div class="lg-tl-meta">暂无活动记录</div>'
            st.markdown(
                f'<div class="lg-timeline-card">'
                f'<h3 style="margin:0 0 8px;font-size:1.08rem;font-weight:800;">{escape(active_card["name"])} · 活动时间线</h3>'
                f'{events_html}</div>',
                unsafe_allow_html=True,
            )
        with tl_r:
            st.markdown(
                f'<div class="lg-timeline-card">'
                f'<h3 style="margin:0 0 8px;font-size:1.08rem;font-weight:800;">快速编辑 · {escape(active_card["name"])}</h3>'
                f'<div class="lg-tl-meta">连接状态：{escape(active_card["connection_status"])} · 平台：{escape(active_card["platform"])}</div>'
                f'</div>',
                unsafe_allow_html=True,
            )
            new_pos = st.text_input("定位标签", value=active_card["position"], key=f"pos_input_{active_card['id']}")
            if st.button("保存定位", key=f"save_pos_{active_card['id']}", type="primary", width="stretch"):
                st.session_state["shop_state"] = update_shop_position(shop_state, active_card["id"], new_pos)
                st.rerun()

    if assignments:
        with st.expander(f"已分配商品明细（真实记录 {len(assignments)} 条）", expanded=False):
            st.dataframe(styled_rows(assignments, ("状态",)), hide_index=True, width="stretch", alt="实际商品到店铺的分配明细")
            product_id = st.selectbox("同款多店对比", sorted({row["商品编号"] for row in assignments}))
            st.dataframe(
                styled_rows([row for row in assignments if row["商品编号"] == product_id], ("状态",)),
                hide_index=True, width="stretch", alt="同款在各店标题价格和状态对比",
            )


def monitor_page():
    page_title("Agent 监控", ":material/smart_toy:")
    db = connect()
    rows = monitor_rows(db)
    summary = monitor_summary(db)
    meta = monitor_run_meta(db)
    db.close()
    if rows:
        if meta:
            run_status_cn = {"completed": "已完成", "running": "运行中", "failed": "失败"}.get(meta["status"], meta["status"])
            st.caption(f"仅显示最近一次运行：run_id {meta['run_id']} · "
                       f"类型 {meta['run_type']} · 状态 {run_status_cn}。")
        st.subheader("本批 Agent 调用汇总（不含跳过）")
        st.altair_chart(bar_chart(summary, label="Agent", value="调用次数", horizontal=True),
                        width="stretch", height=max(230, 45 * len(summary) + 60),
                        alt="最近一批各 Agent 的实际调用次数，不含跳过")
        timed = [row for row in summary if row["平均耗时毫秒"] is not None and row["调用次数"]]
        if timed and any(row["耗时毫秒"] is not None and row["处置"] != "skip" for row in rows):
            st.subheader("平均耗时（本批有实际节点耗时记录）")
            st.altair_chart(bar_chart(timed, label="Agent", value="平均耗时毫秒", horizontal=True),
                            width="stretch", height=max(230, 45 * len(timed) + 60),
                            alt="最近一批有耗时记录的 Agent 平均耗时，单位毫秒")
        display_summary = [
            {
                "Agent": row["Agent"],
                "调用次数": row["调用次数"],
                "平均耗时毫秒": row["平均耗时毫秒"],
                "已导出": row["pass"],
                "已拦截": row["block"],
                "待人工": row["hold"],
                "已跳过": row["skip"],
            }
            for row in summary
        ]
        st.dataframe(display_summary, hide_index=True, width="stretch",
                     alt="最近批次各 Agent 实际调用、平均耗时与中文处置分布")
        if not any(row["Agent"] == "选品 Agent" for row in summary):
            st.caption("选品趋势 Agent：本批未运行。")
        st.subheader("最近一次批量运行节点轨迹")
        products = sorted({row["商品编号"] for row in rows})
        selected = st.selectbox("按商品筛选", ["全部", *products])
        visible = rows if selected == "全部" else [row for row in rows if row["商品编号"] == selected]
        display_visible = [
            {**row, "节点": stage_label(row["节点"])} for row in visible
        ]
        st.dataframe(styled_rows(display_visible, ("处置",)), hide_index=True, width="stretch",
                     alt="本批次逐款节点处置耗时及模型")
    else:
        st.info("尚无真实子 Agent 调用记录；运行主控或选品后才会显示。")


def history_page():
    page_title("历史记录", ":material/history:")
    backups = evaluation_history(ROOT / "output")
    st.subheader("评测备份与失败记录")
    if backups:
        st.dataframe(backups, hide_index=True, width="stretch", alt="评测结果备份和失败记录文件")
    else:
        st.info("尚无评测历史备份。")
    db = connect()
    approvals = approval_history(db)
    db.close()
    st.subheader("人工审批历史")
    if approvals:
        st.dataframe(approvals, hide_index=True, width="stretch", alt="人工审批决定和理由历史")
    else:
        st.info("尚无人工审批记录。")


def settings_page():
    page_title("设置", ":material/settings:")
    if DEMO_READONLY:
        st.info("演示版只读；模型调用与数据写入已关闭。配置和密钥均不读取、不展示。")
        st.table({"运行模式": "只读演示", "模型调用": "禁用", "数据库": "只读"},
                 border="horizontal", width="content")
        return
    settings = {
        "接口地址": "已配置" if os.environ.get("LLM_BASE_URL") else "未配置",
        "API key": "已配置" if os.environ.get("LLM_API_KEY") else "未配置",
        "视觉模型": os.environ.get("LLM_VISION_MODEL") or "未配置",
        "文本模型": os.environ.get("LLM_TEXT_MODEL") or "未配置",
        "Embedding 模型": os.environ.get("EMBEDDING_MODEL") or "默认 BAAI/bge-small-zh-v1.5",
        "RAG_ENABLED": os.environ.get("RAG_ENABLED", "true"),
    }
    st.table(settings, border="horizontal", width="content", alt="模型配置与只读开关状态")
    st.caption("设置只读；请在启动应用的环境中配置，不在页面输入或显示密钥。")


_nav_snapshot = load_results()
_nav_raw_items = _nav_snapshot["items"] if _nav_snapshot else []
_nav_items = effective_items(_nav_raw_items)
_nav_counts = count_statuses(_nav_items)
_nav_db = connect()
_nav_slots = store_slots(_nav_db)
_nav_db.close()
_nav_store_count = len(init_shop_state(_nav_slots, st.session_state.get("shop_state")))
st.logo(str(ROOT / "listingguard_logo.svg"), size="large")
pages = {
    "运营": [
        st.Page(workbench, title="工作台", icon=":material/home:", url_path="workbench"),
        st.Page(product_library, title=f"商品库  {len(_nav_items)}", icon=":material/inventory_2:", url_path="product_library"),
        st.Page(task_page, title="上架任务", icon=":material/checklist:", url_path="tasks"),
        st.Page(approval_center, title=f"审批中心  {_nav_counts['held']}", icon=":material/approval:", url_path="approval_center"),
    ],
    "风控与店铺": [
        st.Page(compliance_page, title=f"合规中心  {_nav_counts['blocked']}", icon=":material/shield:", url_path="compliance"),
        st.Page(shops_page, title=f"店铺管理  {_nav_store_count}", icon=":material/store:", url_path="shops"),
    ],
    "系统": [
        st.Page(monitor_page, title="Agent 监控", icon=":material/smart_toy:", url_path="monitor"),
        st.Page(evaluation_page, title="数据评测", icon=":material/analytics:", url_path="evaluation_page"),
        st.Page(history_page, title="历史记录", icon=":material/history:", url_path="history"),
        st.Page(settings_page, title="设置", icon=":material/settings:", url_path="settings"),
    ],
}
st.navigation(pages).run()
