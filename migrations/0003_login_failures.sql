-- パスワードログインの失敗記録(IPのハッシュ + 時刻)。総当たり対策に使う。
CREATE TABLE login_failures (
  ip TEXT NOT NULL,
  at TEXT NOT NULL
);
CREATE INDEX idx_login_failures ON login_failures (ip, at);
