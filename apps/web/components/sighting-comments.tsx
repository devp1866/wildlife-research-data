import { useState, useCallback, useEffect, useRef } from 'react';
import { api } from '@/lib/api';
import { User, MessageSquare, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { toast } from 'sonner';

function timeAgo(dateString: string) {
  const date = new Date(dateString);
  const now = new Date();
  const diffInSeconds = Math.floor((now.getTime() - date.getTime()) / 1000);

  if (diffInSeconds < 60) return `${diffInSeconds}s ago`;
  const diffInMinutes = Math.floor(diffInSeconds / 60);
  if (diffInMinutes < 60) return `${diffInMinutes}m ago`;
  const diffInHours = Math.floor(diffInMinutes / 60);
  if (diffInHours < 24) return `${diffInHours}h ago`;
  const diffInDays = Math.floor(diffInHours / 24);
  if (diffInDays < 30) return `${diffInDays}d ago`;
  return date.toLocaleDateString();
}

interface CommentType {
  id: string;
  body: string;
  created_at: string;
  user: {
    email: string;
    full_name?: string;
  };
}

export function SightingComments({ projectId, sightingId }: { projectId: string, sightingId: string }) {
  const [comments, setComments] = useState<CommentType[]>([]);
  const [newComment, setNewComment] = useState('');
  const [loading, setLoading] = useState(true);

  const fetchComments = useCallback(async () => {
    try {
      const res = await api.get(`/projects/${projectId}/sightings/${sightingId}/comments`);
      setComments(res.data);
    } catch (err: unknown) {
      console.error('Failed to load comments', err);
    } finally {
      setLoading(false);
    }
  }, [projectId, sightingId]);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void fetchComments();
    });
    return () => {
      cancelled = true;
    };
  }, [fetchComments]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newComment.trim()) return;

    try {
      await api.post(`/projects/${projectId}/sightings/${sightingId}/comments`, { body: newComment });
      setNewComment('');
      fetchComments();
    } catch {
      toast.error('Failed to post comment');
    }
  };

  const scrollRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to bottom when comments are loaded or new one is added
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [comments]);

  return (
    <div className="space-y-4 pt-4 mt-2 border-t border-border-subtle/50">
      <div className="flex items-center gap-2">
        <MessageSquare className="h-4 w-4 text-accent-forest" />
        <h3 className="text-xs font-semibold uppercase text-muted-foreground tracking-wider">Discussion</h3>
      </div>

      <div ref={scrollRef} className="space-y-3 max-h-60 overflow-y-auto pr-2 scroll-smooth">
        {loading ? (
          <p className="text-xs text-muted-foreground">Loading comments...</p>
        ) : comments.length === 0 ? (
          <p className="text-xs text-muted-foreground italic">No comments yet. Be the first to comment.</p>
        ) : (
          comments.map((comment) => (
            <div key={comment.id} className="flex gap-2">
              <div className="h-6 w-6 shrink-0 rounded-full bg-primary/20 flex items-center justify-center text-primary font-bold text-[10px] uppercase">
                {comment.user.full_name?.charAt(0) || comment.user.email?.charAt(0) || <User size={12} />}
              </div>
              <div className="flex-1 bg-surface-sunken p-2 rounded-lg text-sm border border-border-subtle">
                <div className="flex justify-between items-baseline mb-1">
                  <span className="font-medium text-xs">{comment.user.full_name || comment.user.email}</span>
                  <span className="text-[10px] text-muted-foreground">
                    {timeAgo(comment.created_at)}
                  </span>
                </div>
                <p className="text-foreground text-xs whitespace-pre-wrap leading-relaxed">{comment.body}</p>
              </div>
            </div>
          ))
        )}
      </div>

      <form onSubmit={handleSubmit} className="flex gap-2 items-end pt-2">
        <Textarea 
          placeholder="Add a comment..." 
          value={newComment}
          onChange={(e) => setNewComment(e.target.value)}
          className="h-10 min-h-10 py-2 text-xs resize-none rounded-xl bg-surface-sunken border-border-subtle focus-visible:ring-accent-forest"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              if (newComment.trim()) handleSubmit(e);
            }
          }}
        />
        <Button 
          type="submit" 
          size="icon" 
          className="h-10 w-10 shrink-0 rounded-xl bg-accent-forest hover:bg-accent-forest/90 text-white" 
          disabled={!newComment.trim()}
        >
          <Send className="h-4 w-4" />
        </Button>
      </form>
    </div>
  );
}
