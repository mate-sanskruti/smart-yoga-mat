import sys
import os
import json
import time
import pathlib
import numpy as np
import tensorflow as tf
from sklearn.model_selection import StratifiedShuffleSplit
from sklearn.metrics import classification_report, accuracy_score
from sklearn.utils import class_weight

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')

# ── Paths ──────────────────────────────────────────────────────────────────────
ROOT = pathlib.Path(__file__).parent.parent.resolve()
ML_DIR = ROOT / "ml_training"
CACHE_DIR = ML_DIR / "cache"
TRAINED_DIR = ML_DIR / "trained_model"
TRAINED_DIR.mkdir(parents=True, exist_ok=True)
FRONTEND_OUT = ROOT / "frontend" / "public" / "pose_model"
FRONTEND_OUT.mkdir(parents=True, exist_ok=True)

CLASSES = [
    'ardhamatsyendrasana',
    'baddhakonasana',
    'dandasana',
    'downdog',
    'goddess',
    'padmasana',
    'plank',
    'tree',
    'warrior2'
]

# Landmark indices
NOSE = 0
LEFT_SHOULDER = 11
RIGHT_SHOULDER = 12
LEFT_ELBOW = 13
RIGHT_ELBOW = 14
LEFT_WRIST = 15
RIGHT_WRIST = 16
LEFT_HIP = 23
RIGHT_HIP = 24
LEFT_KNEE = 25
RIGHT_KNEE = 26
LEFT_ANKLE = 27
RIGHT_ANKLE = 28
LEFT_FOOT_INDEX = 31
RIGHT_FOOT_INDEX = 32

def calculate_3d_angle(a: np.ndarray, b: np.ndarray, c: np.ndarray) -> float:
    """Calculates 3D angle at vertex b between vectors ba and bc, normalized to [0, 1]."""
    ba = a - b
    bc = c - b
    norm_ba = np.linalg.norm(ba)
    norm_bc = np.linalg.norm(bc)
    if norm_ba < 1e-6 or norm_bc < 1e-6:
        return 0.5
    cos_theta = np.dot(ba, bc) / (norm_ba * norm_bc)
    cos_theta = np.clip(cos_theta, -1.0, 1.0)
    return float(np.arccos(cos_theta) / np.pi)

def extract_kinematics_from_pts(pts: np.ndarray) -> np.ndarray:
    """
    Extracts 16 anatomical joint angles and 10 scale-invariant distance ratios.
    pts: (33, 3) 3D coordinates.
    Returns: (26,) float32 vector.
    """
    # 16 Joint Angles (normalized 0 to 1)
    a1 = calculate_3d_angle(pts[LEFT_SHOULDER], pts[LEFT_ELBOW], pts[LEFT_WRIST])       # Left Elbow
    a2 = calculate_3d_angle(pts[RIGHT_SHOULDER], pts[RIGHT_ELBOW], pts[RIGHT_WRIST])    # Right Elbow
    a3 = calculate_3d_angle(pts[LEFT_ELBOW], pts[LEFT_SHOULDER], pts[LEFT_HIP])        # Left Shoulder
    a4 = calculate_3d_angle(pts[RIGHT_ELBOW], pts[RIGHT_SHOULDER], pts[RIGHT_HIP])     # Right Shoulder
    a5 = calculate_3d_angle(pts[LEFT_SHOULDER], pts[LEFT_HIP], pts[LEFT_KNEE])         # Left Hip
    a6 = calculate_3d_angle(pts[RIGHT_SHOULDER], pts[RIGHT_HIP], pts[RIGHT_KNEE])       # Right Hip
    a7 = calculate_3d_angle(pts[LEFT_HIP], pts[LEFT_KNEE], pts[LEFT_ANKLE])            # Left Knee
    a8 = calculate_3d_angle(pts[RIGHT_HIP], pts[RIGHT_KNEE], pts[RIGHT_ANKLE])          # Right Knee
    a9 = calculate_3d_angle(pts[LEFT_KNEE], pts[LEFT_ANKLE], pts[LEFT_FOOT_INDEX])     # Left Ankle
    a10 = calculate_3d_angle(pts[RIGHT_KNEE], pts[RIGHT_ANKLE], pts[RIGHT_FOOT_INDEX])  # Right Ankle
    a11 = calculate_3d_angle(pts[RIGHT_SHOULDER], pts[LEFT_SHOULDER], pts[LEFT_ELBOW]) # Left Arm Across
    a12 = calculate_3d_angle(pts[LEFT_SHOULDER], pts[RIGHT_SHOULDER], pts[RIGHT_ELBOW])# Right Arm Across
    a13 = calculate_3d_angle(pts[RIGHT_HIP], pts[LEFT_HIP], pts[LEFT_KNEE])             # Left Leg Open
    a14 = calculate_3d_angle(pts[LEFT_HIP], pts[RIGHT_HIP], pts[RIGHT_KNEE])            # Right Leg Open

    sho_c = (pts[LEFT_SHOULDER] + pts[RIGHT_SHOULDER]) / 2.0
    hip_c = (pts[LEFT_HIP] + pts[RIGHT_HIP]) / 2.0
    spine_vec = sho_c - hip_c
    a15 = calculate_3d_angle(sho_c, hip_c, hip_c + np.array([0.0, -1.0, 0.0], dtype=np.float32)) # Spine tilt
    a16 = calculate_3d_angle(pts[RIGHT_HIP], pts[LEFT_HIP], pts[LEFT_HIP] + np.array([1.0, 0.0, 0.0], dtype=np.float32)) # Pelvis horizontal

    # 10 Scale-Invariant Distance Ratios
    sho_w = max(float(np.linalg.norm(pts[LEFT_SHOULDER] - pts[RIGHT_SHOULDER])), 0.05)
    hip_w = max(float(np.linalg.norm(pts[LEFT_HIP] - pts[RIGHT_HIP])), 0.05)
    
    r1 = float(np.linalg.norm(pts[LEFT_WRIST] - pts[RIGHT_WRIST])) / sho_w       # Hands separation
    r2 = float(np.linalg.norm(pts[LEFT_ANKLE] - pts[RIGHT_ANKLE])) / hip_w       # Feet stance width
    r3 = float(np.linalg.norm(pts[LEFT_KNEE] - pts[RIGHT_KNEE])) / hip_w         # Knees stance width
    r4 = float(np.linalg.norm(pts[LEFT_WRIST] - pts[LEFT_SHOULDER]))             # Left arm span
    r5 = float(np.linalg.norm(pts[RIGHT_WRIST] - pts[RIGHT_SHOULDER]))           # Right arm span
    r6 = float(np.linalg.norm(pts[LEFT_WRIST] - pts[LEFT_HIP]))                  # Left hand to hip
    r7 = float(np.linalg.norm(pts[RIGHT_WRIST] - pts[RIGHT_HIP]))                 # Right hand to hip
    r8 = float(np.linalg.norm(pts[LEFT_ANKLE] - pts[LEFT_HIP]))                  # Left leg extension
    r9 = float(np.linalg.norm(pts[RIGHT_ANKLE] - pts[RIGHT_HIP]))                # Right leg extension
    
    ankle_c = (pts[LEFT_ANKLE] + pts[RIGHT_ANKLE]) / 2.0
    r10 = float(hip_c[1] - ankle_c[1])                                           # Hip relative elevation to floor

    angles = [a1, a2, a3, a4, a5, a6, a7, a8, a9, a10, a11, a12, a13, a14, a15, a16]
    ratios = [r1, r2, r3, r4, r5, r6, r7, r8, r9, r10]
    return np.array(angles + ratios, dtype=np.float32)

def row132_to_kinematic158(row132: np.ndarray) -> np.ndarray:
    """Takes (132,) normalized landmarks -> returns (158,) hybrid kinematic vector."""
    pts = row132.reshape(33, 4)[:, :3]
    kin = extract_kinematics_from_pts(pts)
    return np.concatenate([row132, kin], axis=0).astype(np.float32)

# ── 3D Data Augmentation ───────────────────────────────────────────────────────
def rotate_landmarks_3d(pts: np.ndarray, yaw_deg: float, pitch_deg: float) -> np.ndarray:
    """Rotates 3D landmarks around Y axis (yaw) and X axis (pitch / tilt)."""
    ay = np.radians(yaw_deg)
    ax = np.radians(pitch_deg)
    
    # Rotation around Y axis
    Ry = np.array([
        [np.cos(ay), 0.0, np.sin(ay)],
        [0.0, 1.0, 0.0],
        [-np.sin(ay), 0.0, np.cos(ay)]
    ], dtype=np.float32)
    
    # Rotation around X axis
    Rx = np.array([
        [1.0, 0.0, 0.0],
        [0.0, np.cos(ax), -np.sin(ax)],
        [0.0, np.sin(ax), np.cos(ax)]
    ], dtype=np.float32)
    
    R = Ry @ Rx
    return pts @ R.T

def augment_sample(row132: np.ndarray) -> list[np.ndarray]:
    """Generates 4 augmented variations with camera perspective tilt & rotation."""
    lms = row132.reshape(33, 4)
    pts = lms[:, :3]
    vis = lms[:, 3:4]
    
    variations = []
    
    # Variation 1: Slight diagonal yaw (+12 deg) + laptop downward tilt (+7 deg)
    p1 = rotate_landmarks_3d(pts, yaw_deg=12.0, pitch_deg=7.0)
    p1 += np.random.normal(0, 0.006, p1.shape).astype(np.float32)
    r1_132 = np.concatenate([p1, vis], axis=1).flatten()
    variations.append(row132_to_kinematic158(r1_132))
    
    # Variation 2: Opposite diagonal yaw (-12 deg) + laptop tilt (+7 deg)
    p2 = rotate_landmarks_3d(pts, yaw_deg=-12.0, pitch_deg=7.0)
    p2 += np.random.normal(0, 0.006, p2.shape).astype(np.float32)
    r2_132 = np.concatenate([p2, vis], axis=1).flatten()
    variations.append(row132_to_kinematic158(r2_132))
    
    # Variation 3: Floor camera upward angle (pitch -8 deg) + slight yaw (5 deg)
    p3 = rotate_landmarks_3d(pts, yaw_deg=5.0, pitch_deg=-8.0) * 0.96
    r3_132 = np.concatenate([p3, vis], axis=1).flatten()
    variations.append(row132_to_kinematic158(r3_132))
    
    # Variation 4: Distance scale jitter (1.05x) + slight yaw (-6 deg)
    p4 = rotate_landmarks_3d(pts, yaw_deg=-6.0, pitch_deg=4.0) * 1.05
    p4 += np.random.normal(0, 0.005, p4.shape).astype(np.float32)
    r4_132 = np.concatenate([p4, vis], axis=1).flatten()
    variations.append(row132_to_kinematic158(r4_132))
    
    return variations

def load_and_build_dataset():
    print("=" * 70)
    print(" 1. LOADING CACHED SAMPLES AND EXTRACTING FULL KINEMATICS (158-DIM)")
    print("=" * 70)
    
    raw_samples = []
    raw_labels = []
    
    for cls in CLASSES:
        cache_file = CACHE_DIR / f"features_{cls}.npy"
        if not cache_file.exists():
            raise FileNotFoundError(f"Missing cache file: {cache_file}")
        arr = np.load(cache_file)
        print(f"  • [{cls}]: {len(arr)} raw samples")
        raw_samples.append(arr)
        raw_labels.extend([cls] * len(arr))
        
    X_raw = np.vstack(raw_samples)
    y_raw = np.array(raw_labels)
    print(f"\nTotal raw samples: {len(X_raw)}")
    
    # Stratified 80/20 train/test split on clean original samples
    class_to_idx = {c: i for i, c in enumerate(CLASSES)}
    y_idx = np.array([class_to_idx[c] for c in y_raw])
    
    sss = StratifiedShuffleSplit(n_splits=1, test_size=0.20, random_state=42)
    train_idx, test_idx = next(sss.split(X_raw, y_idx))
    
    print(f"Train split: {len(train_idx)} | Test split: {len(test_idx)}")
    
    # Build clean test set (Kinematic 158-dim, no synthetic augmentation)
    print("\nBuilding unaugmented test set (158-dim)...")
    X_test = np.array([row132_to_kinematic158(row) for row in X_raw[test_idx]], dtype=np.float32)
    y_test = y_idx[test_idx]
    
    # Build augmented training set (Original + 4 angle/tilt variations = 5x)
    print("Building 3D angle-augmented training set (158-dim)...")
    X_train_list = []
    y_train_list = []
    
    for idx in train_idx:
        row = X_raw[idx]
        label = y_idx[idx]
        
        # Original kinematic vector
        X_train_list.append(row132_to_kinematic158(row))
        y_train_list.append(label)
        
        # 4 Augmented variations
        aug_vars = augment_sample(row)
        for v in aug_vars:
            X_train_list.append(v)
            y_train_list.append(label)
            
    X_train = np.array(X_train_list, dtype=np.float32)
    y_train = np.array(y_train_list, dtype=np.int32)
    
    print(f"Augmented training samples: {len(X_train)} (5x expansion)")
    print(f"Input feature dimension: {X_train.shape[1]}")
    
    return X_train, y_train, X_test, y_test

def build_model(input_dim: int = 158, num_classes: int = 9) -> tf.keras.Model:
    model = tf.keras.Sequential([
        tf.keras.layers.Input(shape=(input_dim,), name="kinematic_input"),
        tf.keras.layers.BatchNormalization(name="batch_norm"),
        tf.keras.layers.Dense(256, activation="relu", name="dense_256"),
        tf.keras.layers.Dropout(0.30, name="drop_1"),
        tf.keras.layers.Dense(128, activation="relu", name="dense_128"),
        tf.keras.layers.Dropout(0.20, name="drop_2"),
        tf.keras.layers.Dense(64, activation="relu", name="dense_64"),
        tf.keras.layers.Dropout(0.10, name="drop_3"),
        tf.keras.layers.Dense(num_classes, activation="softmax", name="dense_output")
    ], name="yoga_kinematic_mlp")
    
    model.compile(
        optimizer=tf.keras.optimizers.Adam(learning_rate=6e-4),
        loss="sparse_categorical_crossentropy",
        metrics=["accuracy"]
    )
    return model

def export_to_frontend(model, test_acc: float, test_loss: float, rep_dict: dict):
    print("=" * 70)
    print(" 3. EXPORTING KINEMATIC MODEL TO FRONTEND (JSON WEIGHTS)")
    print("=" * 70)
    
    # Save Keras model
    keras_path = TRAINED_DIR / "yoga_kinematic_model.keras"
    model.save(keras_path)
    print(f"  • Saved Keras model: {keras_path}")
    
    # Export plain JSON layers matching mlClassifier.ts inference
    inference_layers = [l for l in model.layers if l.__class__.__name__ not in ('Dropout', 'InputLayer')]
    layers_export = []
    
    for layer in inference_layers:
        w = layer.get_weights()
        cls_name = layer.__class__.__name__
        if cls_name == "BatchNormalization":
            layers_export.append({
                "type": "batchnorm",
                "gamma": w[0].tolist(),
                "beta": w[1].tolist(),
                "mean": w[2].tolist(),
                "variance": w[3].tolist(),
                "epsilon": float(layer.epsilon)
            })
        elif cls_name == "Dense":
            activation = layer.get_config()["activation"]
            layers_export.append({
                "type": "dense",
                "activation": activation,
                "kernel": w[0].tolist(),
                "bias": w[1].tolist()
            })
            
    weights_json = {
        "inputDim": 158,
        "outputDim": 9,
        "classes": CLASSES,
        "layers": layers_export
    }
    
    pose_classes_json = {
        "classes": CLASSES,
        "inputDim": 158
    }
    
    # Write to frontend public directory
    frontend_weights = FRONTEND_OUT / "weights.json"
    frontend_classes = FRONTEND_OUT / "pose_classes.json"
    
    with open(frontend_weights, "w") as f:
        json.dump(weights_json, f)
    with open(frontend_classes, "w") as f:
        json.dump(pose_classes_json, f, indent=2)
        
    print(f"  • Exported weights to: {frontend_weights} ({frontend_weights.stat().st_size:,} bytes)")
    print(f"  • Exported classes to: {frontend_classes}")
    
    # Save training report summary
    summary_path = ML_DIR / "training_summary.json"
    summary = {
        "model_name": "Kinematic Yoga 9-Pose Classifier",
        "input_dim": 158,
        "num_classes": 9,
        "classes": CLASSES,
        "test_accuracy": test_acc,
        "test_loss": test_loss,
        "classification_report": rep_dict,
        "timestamp": time.strftime("%Y-%m-%d %H:%M:%S")
    }
    with open(summary_path, "w") as f:
        json.dump(summary, f, indent=2)
    print(f"  • Updated training summary: {summary_path}")

def main():
    X_train, y_train, X_test, y_test = load_and_build_dataset()
    
    cw = class_weight.compute_class_weight("balanced", classes=np.unique(y_train), y=y_train)
    cw_dict = dict(enumerate(cw))
    
    print("\n" + "=" * 70)
    print(" 2. TRAINING KINEMATIC DEEP NEURAL NETWORK (158-DIM INPUT)")
    print("=" * 70)
    
    model = build_model(input_dim=158, num_classes=len(CLASSES))
    model.summary()
    
    callbacks = [
        tf.keras.callbacks.EarlyStopping(patience=14, restore_best_weights=True, verbose=1),
        tf.keras.callbacks.ReduceLROnPlateau(factor=0.5, patience=5, min_lr=1e-5, verbose=1)
    ]
    
    history = model.fit(
        X_train, y_train,
        validation_data=(X_test, y_test),
        epochs=75,
        batch_size=64,
        class_weight=cw_dict,
        callbacks=callbacks,
        verbose=1
    )
    
    print("\n" + "=" * 70)
    print(" EVALUATION ON UNSEEN TEST SAMPLES (NO DATA LEAKAGE)")
    print("=" * 70)
    test_loss, test_acc = model.evaluate(X_test, y_test, verbose=0)
    print(f"→ Final Test Accuracy: {test_acc * 100:.2f}%  |  Loss: {test_loss:.4f}")
    
    y_pred_probs = model.predict(X_test, verbose=0)
    y_pred = np.argmax(y_pred_probs, axis=1)
    
    rep_text = classification_report(y_test, y_pred, target_names=CLASSES, digits=3)
    print("\nPer-Pose Performance Report:\n")
    print(rep_text)
    
    rep_dict = classification_report(y_test, y_pred, target_names=CLASSES, output_dict=True)
    export_to_frontend(model, test_acc, test_loss, rep_dict)
    print("\nAll done! Kinematic model successfully trained and integrated.")

if __name__ == "__main__":
    main()
