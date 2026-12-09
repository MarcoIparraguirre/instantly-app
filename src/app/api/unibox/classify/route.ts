import { NextRequest, NextResponse } from 'next/server';
import { authorizeWorkspaceRequest } from '@/core/security/workspaceAuth';
import { container } from '@/core/container';
import { checkFeatureAccess } from '@/core/services/WorkspaceQuotaService';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const auth = await authorizeWorkspaceRequest(req, { bodyWorkspaceId: body?.workspaceId, fallbackWorkspaceId: 'ws-primary' });
    if (!auth.ok) return auth.response;
    const workspaceId = auth.workspaceId;
    if (!workspaceId) return NextResponse.json({ error: 'Workspace required' }, { status: 400 });
    const access = await checkFeatureAccess(workspaceId, 'uniboxAi');
    if (!access.allowed) {
      return NextResponse.json(access, { status: access.status });
    }

    const { subject, body: emailBody, leadId, leadName, leadEmail, companyName } = body;

    if (!emailBody) {
      return NextResponse.json({ error: 'Email body is required' }, { status: 400 });
    }

    if (leadId && leadEmail) {
      const lead = await container.leadRepo.getLeadById(leadId);
      if (!lead || lead.workspaceId !== workspaceId || lead.email.toLowerCase() !== String(leadEmail).trim().toLowerCase()) {
        return NextResponse.json({ error: 'Lead not found' }, { status: 404 });
      }
      const result = await container.uniboxClassifier.processIncomingReply(
        subject || '',
        emailBody,
        {
          workspaceId,
          leadId,
          leadName: leadName || leadEmail.split('@')[0],
          leadEmail,
          companyName
        }
      );
      return NextResponse.json(result);
    } else {
      const result = container.uniboxClassifier.classify(subject || '', emailBody, {
        leadName,
        leadEmail,
        companyName
      });
      return NextResponse.json(result);
    }
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Classification error' }, { status: 500 });
  }
}
