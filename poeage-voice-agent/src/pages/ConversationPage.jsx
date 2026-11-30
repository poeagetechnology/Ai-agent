import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Download, MessageSquare, Mic, Pencil, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { TranscriptPanel } from '../components/voice/TranscriptPanel.jsx';
import { Badge, ConfirmDialog, ErrorNotice, Modal, Spinner } from '../components/ui/Feedback.jsx';
import { Button } from '../components/ui/Button.jsx';
import { TextInput } from '../components/ui/Fields.jsx';
import { deleteConversation, renameConversation, subscribeConversation, subscribeMessages } from '../services/conversationService.js';
import { deleteFreeConversation } from '../services/freeService.js';
import { formatDateTime, formatDuration, formatNumber, transcriptToText } from '../lib/format.js';
import { friendlyError } from '../lib/errors.js';

function Meta({ label, children }) {
  return (
    <div>
      <dt className="text-[11px] uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-sm text-slate-200">{children}</dd>
    </div>
  );
}

export default function ConversationPage() {
  const { id } = useParams();
  const { user, isAdmin } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [state, setState] = useState({ id: null, conversation: undefined, messages: [], error: '' });
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const fail = (err) => setState((prev) => ({ ...prev, id, error: friendlyError(err, 'Could not load this conversation.') }));
    const unsubConversation = subscribeConversation(id, (conversation) => setState((prev) => ({ ...prev, id, conversation, error: '' })), fail);
    const unsubMessages = subscribeMessages(id, (messages) => setState((prev) => ({ ...prev, id, messages })), fail);
    return () => {
      unsubConversation();
      unsubMessages();
    };
  }, [id]);

  const current = state.id === id ? state : { conversation: undefined, messages: [], error: '' };
  const { conversation, messages, error } = current;
  const isOwner = conversation?.ownerId === user.uid;

  if (error) return <ErrorNotice message={error} />;
  if (conversation === undefined) return <Spinner label="Loading conversation" />;
  if (conversation === null) return <ErrorNotice message="This conversation no longer exists." />;

  const voice = conversation.mode === 'voice';

  const saveTitle = async () => {
    setBusy(true);
    try {
      await renameConversation(id, title);
      setRenaming(false);
    } catch (err) {
      toast.error(friendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      if (conversation.engine === 'free') await deleteFreeConversation(id);
      else await deleteConversation(id);
      toast.success('Conversation deleted.');
      navigate('/history', { replace: true });
    } catch (err) {
      toast.error(friendlyError(err));
      setBusy(false);
    }
  };

  const download = () => {
    const blob = new Blob([transcriptToText(messages, conversation.title)], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${conversation.title.replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 40) || 'conversation'}.txt`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto max-w-4xl">
      <Link to={isOwner ? '/history' : '/admin'} className="mb-4 inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-white">
        <ArrowLeft className="h-4 w-4" /> Back
      </Link>

      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {voice ? <Mic className="h-5 w-5 text-brand-400" /> : <MessageSquare className="h-5 w-5 text-cyan-300" />}
            <h1 className="tamil truncate text-xl font-semibold text-white sm:text-2xl">{conversation.title}</h1>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Badge tone={voice ? 'blue' : 'slate'}>{voice ? 'Voice' : 'Text'}</Badge>
            <Badge tone="slate">{conversation.agentName}</Badge>
            {conversation.status === 'active' && conversation.engine !== 'free' && <Badge tone="green">In progress</Badge>}
            {conversation.engine === 'free' && <Badge tone="green">Free engine</Badge>}
            {conversation.status === 'expired' && <Badge tone="amber">Ended automatically</Badge>}
            {isAdmin && !isOwner && <Badge tone="amber">{conversation.ownerEmail || 'Other user'}</Badge>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" icon={Download} onClick={download} disabled={messages.length === 0}>Export</Button>
          {isOwner && (
            <>
              <Button variant="secondary" size="sm" icon={Pencil} onClick={() => { setTitle(conversation.title); setRenaming(true); }}>Rename</Button>
              <Button variant="outlineDanger" size="sm" icon={Trash2} onClick={() => setConfirmDelete(true)}>Delete</Button>
            </>
          )}
        </div>
      </div>

      <dl className="card mb-5 grid grid-cols-2 gap-4 p-4 sm:grid-cols-4">
        <Meta label="Started">{formatDateTime(conversation.startedAt)}</Meta>
        <Meta label={voice ? 'Duration' : 'Messages'}>{voice ? formatDuration(conversation.durationSeconds) : formatNumber(conversation.messageCount)}</Meta>
        <Meta label="Language">{conversation.language}</Meta>
        <Meta label="Tokens">{formatNumber((conversation.inputTokens || 0) + (conversation.outputTokens || 0))}</Meta>
      </dl>

      <TranscriptPanel messages={messages.map((m) => ({ ...m, status: 'final' }))} emptyText="No transcript was saved for this conversation." className="h-[55vh] min-h-72" />

      {isOwner && (
        <div className="mt-4 flex justify-end">
          {voice ? (
            <Button
              icon={Mic}
              onClick={() => navigate(conversation.engine === 'free' ? `/voice?agent=${conversation.agentId}` : `/voice?resume=${id}`)}
              disabled={conversation.status === 'active' && conversation.engine !== 'free'}
            >
              {conversation.engine === 'free' ? 'New voice session' : 'Continue by voice'}
            </Button>
          ) : (
            <Button icon={MessageSquare} onClick={() => navigate(`/chat?c=${id}`)}>Continue chat</Button>
          )}
        </div>
      )}

      <Modal
        open={renaming}
        onClose={() => setRenaming(false)}
        title="Rename conversation"
        footer={
          <>
            <Button variant="ghost" onClick={() => setRenaming(false)}>Cancel</Button>
            <Button onClick={saveTitle} loading={busy} disabled={!title.trim()}>Save</Button>
          </>
        }
      >
        <TextInput label="Title" value={title} maxLength={120} onChange={(event) => setTitle(event.target.value)} autoFocus />
      </Modal>

      <ConfirmDialog
        open={confirmDelete}
        title="Delete conversation?"
        message="This permanently deletes the conversation and its transcript. This cannot be undone."
        confirmLabel="Delete"
        danger
        loading={busy}
        onConfirm={remove}
        onClose={() => setConfirmDelete(false)}
      />
    </div>
  );
}
