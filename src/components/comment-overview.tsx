import { memo } from "react";
import type { getContributionRank } from "@/api/live";
import { useWsStore } from "@/store/ws";
import { VirtualScrollArea } from "@/components/virtual-scroll-area";
import type { Comment } from "@/types/comment";

const CompactChat = ({ comment: c }: { comment: Comment }) => (
  <p className="px-1 py-1 text-sm leading-5 wrap-anywhere">
    <span className="mr-1.5 font-medium text-primary">{c.username}</span>
    {c.type === "gift" ? `送出 ${c.giftName} ×${c.giftCount}` : c.message}
  </p>
);

const SuperChats = memo(function SuperChats() {
  const messages = useWsStore((s) => s.superChats);
  return (
    <section aria-label="醒目留言" className="overview-panel">
      <h3>
        醒目留言<span>{messages.length}</span>
      </h3>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 text-sm wrap-anywhere [overflow-anchor:none]">
        {messages.length === 0 && (
          <p className="py-1 text-xs text-muted-foreground">暂无醒目留言</p>
        )}
        {messages
          .slice()
          .reverse()
          .map((item) => (
            <div
              key={item.id}
              className="overview-sc my-1 rounded-sm border-l-2 border-amber-500 bg-amber-500/10 px-2 py-1">
              <strong className="mr-2 text-xs font-semibold">
                {item.username} · ¥{item.amount}
              </strong>
              {item.message}
            </div>
          ))}
      </div>
    </section>
  );
});

type Rank = NonNullable<
  Awaited<ReturnType<typeof getContributionRank>>["item"]
>;
const Audience = memo(function Audience({
  rank,
  hint,
}: {
  rank: Rank;
  hint: string;
}) {
  return (
    <section aria-label="在线榜" className="overview-panel">
      <h3>
        在线榜<span>贡献值</span>
      </h3>
      <div className="min-h-0 flex-1 divide-y overflow-y-auto px-2 text-sm">
        {hint && <p className="py-1 text-xs text-muted-foreground">{hint}</p>}
        {rank.map((user, i) => (
          <div
            key={user.uid}
            className="flex items-center gap-2 py-1 tabular-nums">
            <span className={i < 3 ? "text-primary" : "text-muted-foreground"}>
              {i + 1}
            </span>
            <span className="min-w-0 flex-1 truncate">{user.name}</span>
            <span className="text-xs font-medium">{user.score}</span>
          </div>
        ))}
      </div>
    </section>
  );
});

export function CommentOverview({
  autoScroll,
  rank,
  hint,
}: {
  autoScroll: boolean;
  rank: Rank;
  hint: string;
}) {
  const comments = useWsStore((s) => s.regularMessages);
  return (
    <div className="comment-overview">
      <div className="overview-grid">
        <section aria-label="弹幕" className="overview-panel">
          <h3>
            弹幕<span>{comments.length}</span>
          </h3>
          <div className="min-h-0 flex-1">
            {comments.length ? (
              <VirtualScrollArea
                items={comments}
                autoScroll={autoScroll}
                renderItem={(comment) => <CompactChat comment={comment} />}
              />
            ) : (
              <p className="px-2 py-1 text-xs text-muted-foreground">
                等待新弹幕
              </p>
            )}
          </div>
        </section>
        <SuperChats />
        <Audience rank={rank} hint={hint} />
      </div>
    </div>
  );
}
