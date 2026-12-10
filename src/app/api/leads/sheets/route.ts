import { authorizeWorkspaceRequest } from '@/core/security/workspaceAuth';
import { NextRequest, NextResponse } from 'next/server';
import { GoogleSheetsService, SheetSizeLimitError } from '@/core/services/GoogleSheetsService';
import { container } from '@/core/container';
import { v4 as uuidv4 } from 'uuid';
import { Lead } from '@/types';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { sheetUrlOrId, campaignId, accessToken, previewOnly } = body;

    const auth = await authorizeWorkspaceRequest(req, { bodyWorkspaceId: body?.workspaceId, fallbackWorkspaceId: 'ws-primary' });
    if (!auth.ok) return auth.response;
    const workspaceId = auth.workspaceId || 'ws-primary';
    if (!previewOnly) {
      const campaign = campaignId ? await container.campaignRepo.getCampaignById(campaignId) : null;
      if (!campaign || (campaign.workspaceId || 'ws-primary') !== workspaceId) return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });
    }
    if (!sheetUrlOrId) {
      return NextResponse.json({ error: 'Google Sheet URL or ID is required.' }, { status: 400 });
    }

    const sheetsService = new GoogleSheetsService();
    const rows = await sheetsService.fetchSheetRows(sheetUrlOrId, accessToken, 1000);
    const detectedColumns = sheetsService.getDetectedColumns(rows);
    const suggestedEmailColumn = sheetsService.detectEmailColumn(detectedColumns, rows);

    if (rows.length === 0) {
      return NextResponse.json(
        { error: 'La hoja de cálculo está vacía o no contiene filas de datos debajo del encabezado.' },
        { status: 400 }
      );
    }

    // Step 1 of 2-Step Wizard: Return raw rows & columns so user can select which columns to import
    if (previewOnly) {
      return NextResponse.json({
        success: true,
        preview: true,
        totalRows: rows.length,
        detectedColumns,
        suggestedEmailColumn,
        rows,
        sample: rows.slice(0, 5)
      });
    }

    const mapped = sheetsService.mapRowsToLeads(rows);

    if (mapped.length === 0) {
      return NextResponse.json(
        { error: 'No valid leads found in Sheet. Ensure there is an "email" (or "correo") column.' },
        { status: 400 }
      );
    }

    const targetCampaignId = campaignId;

    const newLeads: Lead[] = mapped.map(item => ({
      id: uuidv4(),
      workspaceId,
      campaignId: targetCampaignId,
      email: item.email,
      firstName: item.firstName || '',
      lastName: item.lastName || '',
      companyName: item.companyName || '',
      website: item.website || '',
      status: 'pending',
      currentStep: 1,
      customVariables: item.customVariables || {}
    }));

    await container.leadRepo.addLeads(newLeads);

    return NextResponse.json({
      success: true,
      importedCount: newLeads.length,
      detectedColumns,
      leads: newLeads,
      sample: newLeads.slice(0, 3)
    });
  } catch (err: unknown) {
    if (err instanceof SheetSizeLimitError) return NextResponse.json({ error: err.message }, { status: 413 });
    console.error('Error importing from Google Sheets:', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Failed to import Google Sheet' }, { status: 500 });
  }
}
