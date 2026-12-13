# -*- coding: utf-8 -*-
"""
Pipeline untuk melatih model Random Forest sesuai project_machine_learning_lengkap.py,
menghasilkan:
1. Prediksi untuk 828 game tanpa skor ulasan (Hidden Gems)
2. Prediksi vs Skor Asli Steam untuk 1.891 game berlabel (Katalog Berlabel)
3. Model bundle (pickle) untuk endpoint prediksi manual (/api/predict)
4. Fallback Logistic Regression weights untuk mode offline (file://)
"""

import json
import os
import pickle
import re
from collections import Counter

import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    accuracy_score,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
)
from sklearn.model_selection import (
    GridSearchCV,
    StratifiedKFold,
    cross_val_predict,
    train_test_split,
)
from sklearn.preprocessing import MultiLabelBinarizer, StandardScaler

RANDOM_STATE = 42
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
RAW_JSON_PATH = os.path.join(BASE_DIR, "steamgames.json")
OUTPUT_DIR = os.path.join(BASE_DIR, "output")
WEB_DATA_DIR = os.path.join(BASE_DIR, "web", "data")

os.makedirs(OUTPUT_DIR, exist_ok=True)
os.makedirs(WEB_DATA_DIR, exist_ok=True)

# 1. Load dataset mentah
with open(RAW_JSON_PATH, encoding="utf-8") as f:
    raw_data = json.load(f)

df = pd.DataFrame(raw_data)
print(f"Dataset mentah: {df.shape}")

# 2. Data Cleaning (identik dengan project_machine_learning_lengkap.py)
df["app_id"] = df["link"].str.extract(r"/app/(\d+)")[0]
df = df.drop_duplicates(subset="app_id", keep="first").reset_index(drop=True)
df["name"] = df["name"].astype(str).str.strip()
df["tags"] = df["tags"].apply(lambda t: [x.strip() for x in t if x and x.strip()])

for c in ["discount", "orig_price", "disc_price"]:
    df[c] = pd.to_numeric(df[c].astype(str).str.strip(), errors="coerce")

bad = df["disc_price"] > df["orig_price"]
df.loc[bad, "orig_price"] = (
    df.loc[bad, "disc_price"] / (1 - df.loc[bad, "discount"] / 100)
).round()

pattern = re.compile(
    r"(\d+)%\s+of the\s+([\d,\.]+)\s+user reviews\s+(for this game|in the last 30 days)"
)


def parse_reviews(review_list):
    out = {
        "score_all": np.nan,
        "n_all": np.nan,
        "score_recent": np.nan,
        "n_recent": np.nan,
    }
    if not isinstance(review_list, list):
        return pd.Series(out)
    for t in review_list:
        m = pattern.search(t)
        if m:
            score = int(m.group(1))
            n = int(re.sub(r"[,\.]", "", m.group(2)))
            if m.group(3) == "for this game":
                out["score_all"], out["n_all"] = score, n
            else:
                out["score_recent"], out["n_recent"] = score, n
    return pd.Series(out)


def review_status(review_list):
    if not isinstance(review_list, list) or len(review_list) == 0:
        return "Belum Ada Ulasan"
    if any("Need more" in x for x in review_list):
        return "Need More Reviews"
    return "Ada Skor"


df = pd.concat([df, df["reviews"].apply(parse_reviews)], axis=1)
df["review_score"] = df["score_all"].fillna(df["score_recent"])
df["n_reviews"] = df["n_all"].fillna(df["n_recent"]).fillna(0).astype(int)
df["review_status"] = df["reviews"].apply(review_status)

# Harga sen -> USD & log transform
df["orig_price_usd"] = (df["orig_price"] / 100.0).fillna(0.0)
df["disc_price_usd"] = (df["disc_price"] / 100.0).fillna(0.0)
df["discount"] = df["discount"].fillna(0.0)
df["log_orig_price"] = np.log1p(df["orig_price_usd"])
df["log_disc_price"] = np.log1p(df["disc_price_usd"])

# Pisahkan game berlabel (1.891) vs game tanpa skor ulasan (828)
df_clean = df.dropna(subset=["review_score"]).copy()
df_clean["target"] = (df_clean["review_score"] >= 80).astype(int)

df_unreviewed = df[df["review_score"].isna()].copy().reset_index(drop=True)
print(f"Game berlabel: {len(df_clean)} | Game tanpa skor ulasan: {len(df_unreviewed)}")

# 3. Split 80:20 stratified (identik dengan notebook)
train_df, test_df = train_test_split(
    df_clean, test_size=0.2, stratify=df_clean["target"], random_state=RANDOM_STATE
)
train_df, test_df = train_df.copy(), test_df.copy()

# 4. Feature Engineering
bins = [0, 5, 10, 20, 40, np.inf]
labels = ["<5", "5-10", "10-20", "20-40", ">40"]


def add_derived_features(d):
    d["n_tags"] = d["tags"].str.len()
    d["saving_usd"] = (d["orig_price_usd"] - d["disc_price_usd"]).clip(lower=0)
    d["is_cheap"] = (d["disc_price_usd"] < 5).astype(int)
    d["deep_discount"] = (d["discount"] >= 75).astype(int)
    d["price_tier"] = pd.cut(d["orig_price_usd"], bins=bins, labels=labels, right=False)
    return d


for d in (train_df, test_df, df_unreviewed):
    add_derived_features(d)

MIN_TAG_FREQ = 20
tag_counts = Counter(t for ts in train_df["tags"] for t in ts)
selected_tags = sorted([t for t, c in tag_counts.items() if c >= MIN_TAG_FREQ])

mlb = MultiLabelBinarizer(classes=selected_tags)
mlb.fit([selected_tags])
sel_set = set(selected_tags)


def tag_matrix(d):
    arr = mlb.transform(d["tags"].apply(lambda ts: [t for t in ts if t in sel_set]))
    return pd.DataFrame(arr, columns=["tag_" + t for t in mlb.classes_], index=d.index)


tag_train = tag_matrix(train_df)
tag_test = tag_matrix(test_df)
tag_unrev = tag_matrix(df_unreviewed)

num_cols = [
    "discount",
    "orig_price_usd",
    "disc_price_usd",
    "log_orig_price",
    "log_disc_price",
    "saving_usd",
    "n_tags",
]
bin_cols = ["is_cheap", "deep_discount"]
scaler = StandardScaler().fit(train_df[num_cols])


def build_X(d, tagm):
    num = pd.DataFrame(scaler.transform(d[num_cols]), columns=num_cols, index=d.index)
    tier = (
        pd.get_dummies(d["price_tier"], prefix="tier")
        .astype(int)
        .reindex(columns=["tier_" + l for l in labels], fill_value=0)
    )
    return pd.concat([num, d[bin_cols], tier, tagm], axis=1)


X_train = build_X(train_df, tag_train)
X_test = build_X(test_df, tag_test)
X_unrev = build_X(df_unreviewed, tag_unrev)
y_train = train_df["target"]
y_test = test_df["target"]

print(f"X_train: {X_train.shape} | X_test: {X_test.shape} | X_unrev: {X_unrev.shape}")

# 5. Train & Tune Random Forest (identik dengan notebook)
cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=RANDOM_STATE)
param_rf = {
    "n_estimators": [200, 300],
    "max_depth": [10, 15, None],
    "min_samples_leaf": [2, 4],
}
grid_rf = GridSearchCV(
    RandomForestClassifier(random_state=RANDOM_STATE, n_jobs=-1),
    param_rf,
    cv=cv,
    scoring="roc_auc",
    n_jobs=-1,
)
grid_rf.fit(X_train, y_train)
rf_model = grid_rf.best_estimator_

# Latih juga Logistic Regression ringan untuk fallback prediksi offline (file://)
lr_fallback = LogisticRegression(C=0.5, max_iter=1000, random_state=RANDOM_STATE)
lr_fallback.fit(X_train, y_train)

y_test_pred = rf_model.predict(X_test)
y_test_prob = rf_model.predict_proba(X_test)[:, 1]

# Out-of-fold probability untuk data train agar perbandingan Prediksi vs Asli di Katalog Berlabel jujur (tidak overfitting)
y_train_oof_prob = cross_val_predict(
    RandomForestClassifier(random_state=RANDOM_STATE, n_jobs=-1, **grid_rf.best_params_),
    X_train,
    y_train,
    cv=cv,
    method="predict_proba",
    n_jobs=-1,
)[:, 1]

metrics = {
    "model_name": "Random Forest Classifier",
    "best_params": grid_rf.best_params_,
    "cv_roc_auc": round(float(grid_rf.best_score_), 4),
    "test_roc_auc": round(float(roc_auc_score(y_test, y_test_prob)), 4),
    "test_accuracy": round(float(accuracy_score(y_test, y_test_pred)), 4),
    "test_precision": round(float(precision_score(y_test, y_test_pred)), 4),
    "test_recall": round(float(recall_score(y_test, y_test_pred)), 4),
    "test_f1": round(float(f1_score(y_test, y_test_pred)), 4),
    "n_train": int(len(X_train)),
    "n_test": int(len(X_test)),
    "n_labeled": int(len(df_clean)),
    "n_features": int(X_train.shape[1]),
    "n_total_dataset": int(len(df)),
    "n_unreviewed": int(len(df_unreviewed)),
}
print("Model Metrics:", json.dumps(metrics, indent=2))

# Feature importances (top 10)
imp_s = pd.Series(rf_model.feature_importances_, index=X_train.columns).sort_values(
    ascending=False
)
top_features = [
    {"feature": feat.replace("tag_", "Tag: "), "importance": round(float(val), 4)}
    for feat, val in imp_s.head(10).items()
]


def gem_tier(p):
    if p >= 0.72:
        return "Sangat Potensial"
    if p >= 0.60:
        return "Potensial Tinggi"
    if p >= 0.50:
        return "Cukup Menjanjikan"
    return "Perlu Pertimbangan"


# 6. Build 828 Hidden Gems (Unreviewed)
probs_unrev = rf_model.predict_proba(X_unrev)[:, 1]
df_unreviewed["prob_positif"] = probs_unrev
df_unreviewed = df_unreviewed.sort_values(
    ["prob_positif", "discount", "disc_price_usd"], ascending=[False, False, True]
).reset_index(drop=True)

games_unreviewed = []
for idx, row in df_unreviewed.iterrows():
    app_id = str(row["app_id"]) if pd.notna(row["app_id"]) else ""
    raw_link = str(row["link"]) if pd.notna(row["link"]) else ""
    clean_link = f"https://store.steampowered.com/app/{app_id}/" if app_id else raw_link
    prob = float(row["prob_positif"])
    games_unreviewed.append(
        {
            "rank": idx + 1,
            "app_id": app_id,
            "name": row["name"],
            "orig_price": round(float(row["orig_price_usd"]), 2),
            "disc_price": round(float(row["disc_price_usd"]), 2),
            "discount": int(round(float(row["discount"]))),
            "saving": round(float(row["saving_usd"]), 2),
            "prob": round(prob, 4),
            "prob_pct": round(prob * 100, 1),
            "tier": gem_tier(prob),
            "review_status": row["review_status"],
            "tags": row["tags"],
            "n_tags": int(row["n_tags"]),
            "link": clean_link,
        }
    )

# 7. Build 1.891 Labeled Games (Prediksi Model vs Skor Asli Steam)
train_df = train_df.copy()
test_df = test_df.copy()
train_df["prob_positif"] = y_train_oof_prob
train_df["split"] = "Train (CV)"
test_df["prob_positif"] = y_test_prob
test_df["split"] = "Test"

df_labeled_all = pd.concat([test_df, train_df], axis=0).sort_values(
    ["n_reviews", "review_score", "prob_positif"], ascending=[False, False, False]
).reset_index(drop=True)

games_labeled = []
for idx, row in df_labeled_all.iterrows():
    app_id = str(row["app_id"]) if pd.notna(row["app_id"]) else ""
    raw_link = str(row["link"]) if pd.notna(row["link"]) else ""
    clean_link = f"https://store.steampowered.com/app/{app_id}/" if app_id else raw_link
    prob = float(row["prob_positif"])
    pred_target = 1 if prob >= 0.5 else 0
    actual_target = int(row["target"])
    games_labeled.append(
        {
            "rank": idx + 1,
            "app_id": app_id,
            "name": row["name"],
            "orig_price": round(float(row["orig_price_usd"]), 2),
            "disc_price": round(float(row["disc_price_usd"]), 2),
            "discount": int(round(float(row["discount"]))),
            "saving": round(float(row["saving_usd"]), 2),
            "prob": round(prob, 4),
            "prob_pct": round(prob * 100, 1),
            "tier": gem_tier(prob),
            "pred_target": pred_target,
            "pred_label": "Positif Tinggi" if pred_target == 1 else "Kurang Positif",
            "actual_score": int(round(float(row["review_score"]))),
            "n_reviews": int(row["n_reviews"]),
            "actual_target": actual_target,
            "actual_label": "Positif Tinggi" if actual_target == 1 else "Kurang Positif",
            "is_correct": bool(pred_target == actual_target),
            "split": row["split"],
            "tags": row["tags"],
            "n_tags": int(row["n_tags"]),
            "link": clean_link,
        }
    )

# Genre list untuk filter (dihitung per katalog)
PREFERRED_GENRES = [
    "Indie",
    "Action",
    "Adventure",
    "Casual",
    "RPG",
    "Simulation",
    "Strategy",
    "Puzzle",
    "Horror",
    "Platformer",
    "Survival",
    "Sci-fi",
    "Fantasy",
    "Shooter",
    "Story Rich",
    "Roguelike",
    "Roguelite",
    "Visual Novel",
    "Co-op",
    "Multiplayer",
    "VR",
    "Sports",
    "Racing",
    "Anime",
    "Pixel Graphics",
    "Relaxing",
]


def build_genre_list(df_sub):
    cnt = Counter(t for ts in df_sub["tags"] for t in ts)
    res = [{"name": g, "count": int(cnt[g])} for g in PREFERRED_GENRES if cnt[g] >= 10]
    res.sort(key=lambda x: x["count"], reverse=True)
    return res


genres_unreviewed = build_genre_list(df_unreviewed)
genres_labeled = build_genre_list(df_labeled_all)

# Daftar 217 tag yang dikenali model (diurutkan berdasarkan frekuensi di data train untuk pemilih tag manual)
model_tags = [
    {"name": t, "count": int(tag_counts[t])}
    for t in sorted(selected_tags, key=lambda x: (-tag_counts[x], x))
]

# Parameter fallback offline (Logistic Regression + StandardScaler)
fallback_model = {
    "feature_names": list(X_train.columns),
    "num_cols": num_cols,
    "scaler_mean": [round(float(v), 6) for v in scaler.mean_],
    "scaler_scale": [round(float(v), 6) for v in scaler.scale_],
    "intercept": round(float(lr_fallback.intercept_[0]), 6),
    "coef": [round(float(v), 6) for v in lr_fallback.coef_[0]],
}

payload = {
    "meta": metrics,
    "top_features": top_features,
    "genres": genres_unreviewed,
    "genres_labeled": genres_labeled,
    "model_tags": model_tags,
    "fallback_model": fallback_model,
    "games": games_unreviewed,
    "labeled_games": games_labeled,
}

# Simpan model bundle untuk server.py (/api/predict)
bundle_path = os.path.join(OUTPUT_DIR, "model_bundle.pkl")
with open(bundle_path, "wb") as f:
    pickle.dump(
        {
            "rf_model": rf_model,
            "scaler": scaler,
            "mlb": mlb,
            "selected_tags": selected_tags,
            "num_cols": num_cols,
            "bin_cols": bin_cols,
            "price_bins": bins,
            "price_labels": labels,
            "feature_columns": list(X_train.columns),
            "feature_importances": dict(zip(X_train.columns, rf_model.feature_importances_)),
        },
        f,
    )

# Simpan output JSON & CSV
json_out_path = os.path.join(OUTPUT_DIR, "hidden_gems.json")
with open(json_out_path, "w", encoding="utf-8") as f:
    json.dump(payload, f, ensure_ascii=False)

csv_unrev_path = os.path.join(OUTPUT_DIR, "hidden_gems_predictions.csv")
pd.DataFrame(games_unreviewed).drop(columns=["tags"]).assign(
    tags=df_unreviewed["tags"].apply(lambda t: ", ".join(t))
).to_csv(csv_unrev_path, index=False)

csv_labeled_path = os.path.join(OUTPUT_DIR, "labeled_games_comparison.csv")
pd.DataFrame(games_labeled).drop(columns=["tags"]).assign(
    tags=df_labeled_all["tags"].apply(lambda t: ", ".join(t))
).to_csv(csv_labeled_path, index=False)

# Simpan ke web/data/games_data.js
js_out_path = os.path.join(WEB_DATA_DIR, "games_data.js")
with open(js_out_path, "w", encoding="utf-8") as f:
    f.write("window.HIDDEN_GEMS_DATA = ")
    json.dump(payload, f, ensure_ascii=False)
    f.write(";\n")

correct_labeled = sum(1 for g in games_labeled if g["is_correct"])
print(
    f"\nSelesai! Exported:\n"
    f" - {len(games_unreviewed)} Hidden Gems (tanpa ulasan)\n"
    f" - {len(games_labeled)} Katalog Berlabel (akurasi perbandingan: {correct_labeled}/{len(games_labeled)} = {correct_labeled/len(games_labeled)*100:.1f}%)\n"
    f" - {len(model_tags)} tag model untuk fitur Cek Game Incaranmu\n"
    f" - Model bundle: {bundle_path}"
)
print("\nTop 5 Game Populer di Katalog Berlabel:")
for g in games_labeled[:5]:
    status = "COCOK" if g["is_correct"] else "MELENCENG"
    print(
        f"  {g['name']} ({g['n_reviews']:,} ulasan) | Asli: {g['actual_score']}% | Pred RF: {g['prob_pct']}% [{status}]"
    )
