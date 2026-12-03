import {PageHeader} from '../../src/components/page-header';
import {createRoot} from 'react-dom/client';
import {DashboardHome,DashboardOverview,ShopeeDeadlineBanner} from '../../src/components/dashboard-home';
import {FiscalOperationList,type OperationDisplay} from '../../src/components/fiscal-operation-list';
import {WorkspaceShell} from '../../src/components/workspace-shell';
import {QuickReportReview} from '../../src/components/quick-report-review';
import {partialUiData} from './quick-fixture';
import {shopeeDeadlineNotice} from '../../src/lib/shopee-deadline';
import './workflow-actions';
const query=new URLSearchParams(location.search);
const screen=query.get('screen');
const deadlineNotice=query.has('deadline')?shopeeDeadlineNotice(new Date(query.get('deadline')!)):null;
window.workflowUiTest={calls:0,companyId:'test-company',fileSize:0,passwordLength:0};
const operations:OperationDisplay[]=['authorized','queued','uncertain','cancelled'].map((status,index)=>({id:'synthetic-'+index,batch_id:'synthetic-batch',status,reason:status==='uncertain'?'response_invalid':null,amount:'113.65',environment:'production',recipient:{legalName:['Loja Aurora','Studio Essencial','Casa Azul','Moda Horizonte'][index]},competence_date:'2026-11-30',transmit_count:['authorized','uncertain'].includes(status)?1:0,dps_id:null}));
createRoot(document.getElementById('root')!).render(<WorkspaceShell email="demo@example.com" name="Conta demonstrativa" companyId="test-company" companies={[{id:'test-company',cnpj:'11222333000181',legal_name:'Empresa de demonstração'}]} active={screen==='notas'?'invoices':screen==='revisao'?'imports':'overview'}>
 {screen==='notas'?<div className="dashboard-content"><PageHeader title="Notas" description="Consulte suas emissões e acompanhe as pendências."/><FiscalOperationList operations={operations} filterable/></div>:screen==='revisao'?<div className="dashboard-content"><QuickReportReview initial={partialUiData()}/></div>:<DashboardHome companyName="Empresa de demonstração" importHref="/painel/importacoes">{deadlineNotice&&<ShopeeDeadlineBanner notice={deadlineNotice} standaloneHref="/painel/notas/nova?empresa=test-company"/>}<DashboardOverview totals={{authorized:328,queued:15,uncertain:6,cancelled:1}} notes={operations} month="2026-11" notesHref="/painel/notas" batches={[{id:'synthetic-batch',origin:'report',environment:'production',created_at:'2026-11-30T12:00:00Z',total:2500,authorized:2500,running:0,attention:0,fileName:'Relatório mensal da Shopee com nome extenso para testar o comportamento da linha.csv'}]}/></DashboardHome>}
</WorkspaceShell>);
