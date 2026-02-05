import { useEffect, useMemo, useState } from "react";
import toast, { Toaster } from "react-hot-toast";

const API = "http://127.0.0.1:8000";

function classNames(...xs) {
  return xs.filter(Boolean).join(" ");
}

function Spinner() {
  return (
    <div className="inline-flex items-center gap-2">
      <div className="h-4 w-4 animate-spin rounded-full border-2 border-zinc-300 border-t-zinc-800" />
      <span className="text-sm text-zinc-600">로딩중...</span>
    </div>
  );
}

function Card({ title, children, right }) {
  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex items-center justify-between gap-4">
        <h3 className="text-base font-semibold text-zinc-900">{title}</h3>
        {right}
      </div>
      {children}
    </div>
  );
}

function Badge({ status }) {
  const isOff = status === "휴무";
  return (
    <span
      className={classNames(
        "inline-flex items-center rounded-full px-3 py-1 text-sm font-medium",
        isOff ? "bg-zinc-100 text-zinc-700" : "bg-emerald-100 text-emerald-700"
      )}
    >
      {status}
    </span>
  );
}

function Modal({ open, onClose, title, children }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="absolute left-1/2 top-1/2 w-[92vw] max-w-3xl -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-white p-4 shadow-xl">
        <div className="mb-3 flex items-center justify-between">
          <div className="text-sm font-semibold text-zinc-900">{title}</div>
          <button
            onClick={onClose}
            className="rounded-lg px-2 py-1 text-sm text-zinc-600 hover:bg-zinc-100"
          >
            닫기
          </button>
        </div>
        <div className="max-h-[75vh] overflow-auto">{children}</div>
      </div>
    </div>
  );
}

export default function App() {
  const [today, setToday] = useState(null);
  const [week, setWeek] = useState(null);

  const [salesCount, setSalesCount] = useState("");
  const [salesAmount, setSalesAmount] = useState("");

  const [pageLoading, setPageLoading] = useState(true);
  const [savingSales, setSavingSales] = useState(false);
  const [uploading, setUploading] = useState(false);

  const [selectedImage, setSelectedImage] = useState(null);

  const isOff = useMemo(() => {
    return today?.work_log?.status === "휴무";
  }, [today]);

  const loadToday = async () => {
    const res = await fetch(`${API}/work-logs/today/detail`);
    if (!res.ok) throw new Error("오늘 데이터 조회 실패");
    return await res.json();
  };

  const loadWeek = async () => {
    const res = await fetch(`${API}/work-logs/week-summary`);
    if (!res.ok) throw new Error("주간 요약 조회 실패");
    return await res.json();
  };

  const reloadAll = async () => {
    setPageLoading(true);
    try {
      const [t, w] = await Promise.all([loadToday(), loadWeek()]);
      setToday(t);
      setWeek(w);
      setSalesCount(String(t.work_log.sales_count ?? ""));
      setSalesAmount(String(t.work_log.sales_amount ?? ""));
    } catch (e) {
      toast.error(e.message || "불러오기 실패");
    } finally {
      setPageLoading(false);
    }
  };

  useEffect(() => {
    reloadAll();
  }, []);

  // status 토글: upsert로 status만 변경(너가 말한 방식)
  const toggleStatus = async () => {
    if (!today) return;
    const next = today.work_log.status === "휴무" ? "출근" : "휴무";

    try {
      const res = await fetch(`${API}/work-logs/upsert`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          work_date: today.date,
          status: next,
          // upsert가 전체 필드 요구하면 아래 유지
          sales_count: today.work_log.sales_count ?? 0,
          sales_amount: today.work_log.sales_amount ?? 0,
          note: today.work_log.note ?? null,
        }),
      });

      if (!res.ok) {
        const err = await res.json();
        toast.error(err.detail || "상태 변경 실패");
        return;
      }

      toast.success(`상태 변경: ${next}`);
      await reloadAll();
    } catch {
      toast.error("상태 변경 실패");
    }
  };

  const saveSales = async () => {
    if (!today) return;

    const body = {};
    if (salesCount !== "") body.sales_count = Number(salesCount);
    if (salesAmount !== "") body.sales_amount = Number(salesAmount);

    setSavingSales(true);
    try {
      const res = await fetch(`${API}/work-logs/today/sales`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const err = await res.json();
        toast.error(err.detail || "판매 저장 실패");
        return;
      }

      toast.success("판매 저장 완료");
      await reloadAll();
    } catch {
      toast.error("판매 저장 실패");
    } finally {
      setSavingSales(false);
    }
  };

  const uploadPhoto = async (file) => {
    if (!file) return;

    setUploading(true);
    try {
      // 1) presign
      const presignRes = await fetch(`${API}/attachments/presign/today`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          filename: file.name,
          content_type: file.type,
        }),
      });

      if (!presignRes.ok) {
        const err = await presignRes.json();
        toast.error(err.detail || "presign 실패");
        return;
      }
      const presign = await presignRes.json();

      // 2) S3 PUT 업로드
      const putRes = await fetch(presign.upload_url, {
        method: "PUT",
        headers: { "Content-Type": file.type },
        body: file,
      });

      if (!putRes.ok) {
        toast.error("S3 업로드 실패");
        return;
      }

      // 3) confirm
      const confirmRes = await fetch(`${API}/attachments/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          work_log_id: presign.work_log_id,
          file_key: presign.file_key,
          original_filename: file.name,
        }),
      });

      if (!confirmRes.ok) {
        const err = await confirmRes.json();
        toast.error(err.detail || "confirm 실패");
        return;
      }

      toast.success("사진 업로드 완료");
      await reloadAll();
    } catch {
      toast.error("업로드 실패");
    } finally {
      setUploading(false);
    }
  };

  const fmtMoney = (n) => {
    if (n === null || n === undefined) return "-";
    try {
      return Number(n).toLocaleString("ko-KR");
    } catch {
      return String(n);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-50">
      <Toaster position="top-right" />

      <div className="mx-auto max-w-5xl px-4 py-8">
        <div className="mb-6 flex items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-zinc-900">오늘 대시보드</h1>
            <p className="mt-1 text-sm text-zinc-600">판매 입력 · 사진 업로드 · 오늘 기록 확인</p>
          </div>
          <button
            onClick={reloadAll}
            className="rounded-xl border border-zinc-200 bg-white px-4 py-2 text-sm font-medium text-zinc-700 shadow-sm hover:bg-zinc-100"
          >
            새로고침
          </button>
        </div>

        {pageLoading || !today ? (
          <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
            <Spinner />
          </div>
        ) : (
          <>
            {/* 2열 반응형 그리드 */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {/* 오늘 상태 카드 */}
              <Card
                title="오늘 상태"
                right={<Badge status={today.work_log.status} />}
              >
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm text-zinc-600">날짜</div>
                    <div className="mt-1 text-lg font-semibold text-zinc-900">{today.date}</div>
                  </div>

                  <button
                    onClick={toggleStatus}
                    className={classNames(
                      "rounded-xl px-4 py-2 text-sm font-semibold shadow-sm transition",
                      today.work_log.status === "휴무"
                        ? "bg-emerald-600 text-white hover:bg-emerald-700"
                        : "bg-zinc-900 text-white hover:bg-black"
                    )}
                  >
                    {today.work_log.status === "휴무" ? "출근으로 변경" : "휴무로 변경"}
                  </button>
                </div>

                <div className="mt-3 text-sm text-zinc-600">
                  {today.work_log.status === "휴무"
                    ? "휴무일에는 판매 입력/사진 업로드가 제한됩니다."
                    : "출근 상태입니다. 판매 입력과 사진 업로드가 가능합니다."}
                </div>
              </Card>

              {/* (보너스) 주간 요약 카드 */}
              <Card title="이번 주 요약">
                {!week ? (
                  <Spinner />
                ) : (
                  <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-xl bg-zinc-50 p-3">
                      <div className="text-xs text-zinc-600">출근일</div>
                      <div className="mt-1 text-lg font-bold text-zinc-900">{week.work_days}</div>
                    </div>
                    <div className="rounded-xl bg-zinc-50 p-3">
                      <div className="text-xs text-zinc-600">판매합계</div>
                      <div className="mt-1 text-lg font-bold text-zinc-900">{fmtMoney(week.sales_amount_sum)}</div>
                    </div>
                    <div className="rounded-xl bg-zinc-50 p-3">
                      <div className="text-xs text-zinc-600">사진 올린 날</div>
                      <div className="mt-1 text-lg font-bold text-zinc-900">{week.photo_days}</div>
                    </div>
                  </div>
                )}

                {week && (
                  <div className="mt-3 text-xs text-zinc-500">
                    {week.week_start} ~ {week.week_end}
                  </div>
                )}
              </Card>

              {/* 판매 입력 카드 */}
              <Card
                title="판매 입력"
                right={
                  savingSales ? <Spinner /> : null
                }
              >
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="text-sm font-medium text-zinc-700">판매 수량</label>
                    <input
                      disabled={isOff}
                      value={salesCount}
                      onChange={(e) => setSalesCount(e.target.value)}
                      className={classNames(
                        "mt-1 w-full rounded-xl border px-3 py-2 text-sm outline-none",
                        isOff ? "bg-zinc-100 text-zinc-500" : "border-zinc-200 bg-white focus:border-zinc-400"
                      )}
                      placeholder="예: 10"
                    />
                  </div>

                  <div>
                    <label className="text-sm font-medium text-zinc-700">판매 금액</label>
                    <input
                      disabled={isOff}
                      value={salesAmount}
                      onChange={(e) => setSalesAmount(e.target.value)}
                      className={classNames(
                        "mt-1 w-full rounded-xl border px-3 py-2 text-sm outline-none",
                        isOff ? "bg-zinc-100 text-zinc-500" : "border-zinc-200 bg-white focus:border-zinc-400"
                      )}
                      placeholder="예: 650000"
                    />
                  </div>
                </div>

                {isOff && (
                  <div className="mt-3 rounded-xl bg-zinc-50 p-3 text-sm text-zinc-700">
                    휴무 상태에서는 판매 입력이 불가합니다. <b>출근으로 변경</b> 후 입력하세요.
                  </div>
                )}

                <div className="mt-4 flex items-center justify-end gap-2">
                  <button
                    disabled={isOff || savingSales}
                    onClick={saveSales}
                    className={classNames(
                      "rounded-xl px-4 py-2 text-sm font-semibold shadow-sm transition",
                      isOff || savingSales
                        ? "bg-zinc-200 text-zinc-500"
                        : "bg-zinc-900 text-white hover:bg-black"
                    )}
                  >
                    저장
                  </button>
                </div>
              </Card>

              {/* 사진 업로드 카드 */}
              <Card title="사진 업로드" right={uploading ? <Spinner /> : null}>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="text-sm text-zinc-600">
                    카메라/갤러리에서 사진을 선택하면 바로 업로드됩니다.
                  </div>

                  <label
                    className={classNames(
                      "inline-flex cursor-pointer items-center justify-center rounded-xl px-4 py-2 text-sm font-semibold shadow-sm transition",
                      isOff || uploading
                        ? "bg-zinc-200 text-zinc-500 cursor-not-allowed"
                        : "bg-emerald-600 text-white hover:bg-emerald-700"
                    )}
                  >
                    사진 선택
                    <input
                      type="file"
                      accept="image/*"
                      disabled={isOff || uploading}
                      className="hidden"
                      onChange={(e) => uploadPhoto(e.target.files?.[0])}
                    />
                  </label>
                </div>

                {isOff && (
                  <div className="mt-3 rounded-xl bg-zinc-50 p-3 text-sm text-zinc-700">
                    휴무 상태에서는 사진 업로드가 불가합니다. <b>출근으로 변경</b> 후 업로드하세요.
                  </div>
                )}
              </Card>
            </div>

            {/* 오늘 사진 갤러리 */}
            <div className="mt-4">
              <Card title="오늘 사진 갤러리">
                {today.attachments.length === 0 ? (
                  <div className="text-sm text-zinc-600">아직 사진이 없어요.</div>
                ) : (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {today.attachments.map((a) => (
                      <button
                        key={a.id}
                        onClick={() => setSelectedImage(a)}
                        className="group overflow-hidden rounded-2xl border border-zinc-200 bg-white"
                      >
                        <img
                          src={a.view_url}
                          alt={a.original_filename}
                          className="h-40 w-full object-cover transition group-hover:scale-[1.02]"
                          loading="lazy"
                        />
                        <div className="truncate px-3 py-2 text-left text-xs text-zinc-600">
                          {a.original_filename}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </Card>
            </div>

            {/* 모달 */}
            <Modal
              open={!!selectedImage}
              onClose={() => setSelectedImage(null)}
              title={selectedImage?.original_filename || "사진"}
            >
              {selectedImage && (
                <img
                  src={selectedImage.view_url}
                  alt={selectedImage.original_filename}
                  className="w-full rounded-xl"
                />
              )}
            </Modal>
          </>
        )}
      </div>
    </div>
  );
}
