"use client";

import { useState, useEffect } from "react";
import { useRef as useReactRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";

import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/page-header";
import { PreviewEditalTabs } from "./preview-edital-tabs";

export default function ImportsPage() {
	const router = useRouter();
	const searchParams = useSearchParams();
	const pncpUrl = searchParams.get('pncpUrl');
	const [form, setForm] = useState({ orgao: '', numeroProcesso: '', numeroEdital: '', ano: '' });
	const [loading, setLoading] = useState(false);
	const [jobs, setJobs] = useState<any[]>([]);
	const [pdfFiles, setPdfFiles] = useState<File[]>([]);
	const [selectedForAi, setSelectedForAi] = useState<Set<number>>(new Set());
	const [isReading, setIsReading] = useState(false);
	const [isPaused, setIsPaused] = useState(false);
	const [autoFetching, setAutoFetching] = useState(false);
	// Rastreia origem dos arquivos: 'pncp' (baixado do PNCP), 'zip' (extraído de ZIP), 'direct' (upload manual)
	const [fileOrigins, setFileOrigins] = useState<Array<'pncp' | 'zip' | 'direct'>>([]);
	// Nome do ZIP de onde cada arquivo foi extraído (se aplicável)
	const [fileZipNames, setFileZipNames] = useState<(string | null)[]>([]);
	const [summary, setSummary] = useState<string>('');
	const [extractedData, setExtractedData] = useState<any>(null);
	const [liveItems, setLiveItems] = useState<any[]>([]);
	const [colWidths, setColWidths] = useState<number[]>([220, 200, 150, 300, 110, 110, 90]);
	const [dragColIndex, setDragColIndex] = useState<number | null>(null);
	const dragStartX = useReactRef(0);
	const dragStartWidth = useReactRef(0);
	const [error, setError] = useState<string | null>(null);
	const [progress, setProgress] = useState<string>('');
	const [progressStep, setProgressStep] = useState<number>(0);
	const [progressTotal, setProgressTotal] = useState<number>(0);
	const [selectedCompanyId, setSelectedCompanyId] = useState<string>('');
	const [companies, setCompanies] = useState<any[]>([]);
	const fileInputRef = useReactRef<HTMLInputElement>(null);
	const [editingId, setEditingId] = useState<string | null>(null);
	const [editValues, setEditValues] = useState({ processo: '', modalidade: '', data: '' });
	const [savingId, setSavingId] = useState<string | null>(null);
	const [savedImportJobId, setSavedImportJobId] = useState<string | null>(null);
	const [confirmingImport, setConfirmingImport] = useState(false);

	useEffect(() => {
		if (dragColIndex === null) return;
		const handleMove = (event: MouseEvent) => {
			const delta = event.clientX - dragStartX.current;
			setColWidths((prev) =>
				prev.map((width, index) => {
					if (index !== dragColIndex) return width;
					return Math.max(70, dragStartWidth.current + delta);
				})
			);
		};
		const handleUp = () => setDragColIndex(null);
		document.addEventListener('mousemove', handleMove);
		document.addEventListener('mouseup', handleUp);
		return () => {
			document.removeEventListener('mousemove', handleMove);
			document.removeEventListener('mouseup', handleUp);
		};
	}, [dragColIndex]);

	useEffect(() => {
		fetchJobs();
		fetchCompanies();
	}, []);

	// Auto-baixar anexos do PNCP quando pncpUrl estiver presente
	useEffect(() => {
		if (!pncpUrl) return;
		// Só tenta auto-baixar se for URL do PNCP
		if (pncpUrl.includes('pncp.gov.br')) {
			autoFetchPncpAnexos(pncpUrl);
		}
	}, [pncpUrl]);

	const autoFetchPncpAnexos = async (url: string) => {
		setAutoFetching(true);
		setError(null);
		setProgress('Buscando anexos do PNCP...');
		try {
			console.log('[autoFetch] Buscando anexos para:', url);
			let res: Response | null = null;
			// Retry até 3 vezes — PNCP pode estar lento
			for (let attempt = 1; attempt <= 3; attempt++) {
				setProgress(`Buscando anexos no PNCP${attempt > 1 ? ` (tentativa ${attempt}/3)...` : '...'}`);
				try {
					res = await fetch(`/api/pncp-anexos?pncpUrl=${encodeURIComponent(url)}`, {
					 signal: AbortSignal.timeout(25000),
					});
					if (res.ok) break;
				} catch (e: any) {
					console.warn(`[autoFetch] Tentativa ${attempt} falhou:`, e?.message);
					if (attempt < 3) {
						setProgress(`PNCP lento, tentando novamente (${attempt + 1}/3)...`);
						await new Promise(r => setTimeout(r, 2000));
					}
				}
			}
			if (!res || !res.ok) {
				const data = res ? await res.json().catch(() => ({})) : {};
				setError(data.error || data.message || 'O PNCP demorou para responder. Baixe o edital manualmente no PNCP e faça upload do ZIP/PDF aqui.');
				return;
			}
			console.log('[autoFetch] pncp-anexos status:', res.status);
			const data = await res.json();
			const arquivos = data.arquivos || [];
			console.log('[autoFetch] Arquivos encontrados:', arquivos.length, arquivos);
			if (arquivos.length === 0) {
				setError(data.message || 'Nenhum anexo encontrado no PNCP. Faça upload manual do arquivo.');
				return;
			}

			setProgress(`Baixando ${arquivos.length} anexo(s) do PNCP...`);

			// Baixa cada arquivo via proxy do servidor (contorna CORS do PNCP)
			const files: File[] = [];
			for (let i = 0; i < arquivos.length; i++) {
				const arq = arquivos[i];
				setProgress(`Baixando (${i + 1}/${arquivos.length}): ${arq.titulo}...`);
				try {
					// Usa o proxy /api/pncp-download para contornar CORS
					const proxyUrl = `/api/pncp-download?url=${encodeURIComponent(arq.url)}&filename=${encodeURIComponent(arq.titulo || `anexo-${i + 1}`)}`;
					console.log('[autoFetch] Baixando via proxy:', proxyUrl);
					const fileRes = await fetch(proxyUrl);
					console.log('[autoFetch] Download status:', fileRes.status);
					if (!fileRes.ok) {
						const errText = await fileRes.text().catch(() => '');
						console.warn(`[autoFetch] Erro ${fileRes.status} ao baixar ${arq.titulo}:`, errText);
						continue;
					}
					const blob = await fileRes.blob();
					console.log(`[autoFetch] Blob: ${(blob.size / 1024).toFixed(1)}KB type=${blob.type}`);
					const filename = arq.titulo || `anexo-${i + 1}`;
					let mime = blob.type || 'application/octet-stream';
					const name = filename.toLowerCase().endsWith('.pdf') ? filename
						: filename.toLowerCase().endsWith('.zip') ? filename
						: `${filename}.pdf`;
					files.push(new File([blob], name, { type: mime }));
					console.log(`[autoFetch] Baixado: ${name} (${(blob.size / 1024 / 1024).toFixed(2)}MB)`);
				} catch (e) {
					console.warn(`Erro ao baixar ${arq.titulo}:`, e);
				}
			}

			if (files.length === 0) {
				setError('Não foi possível baixar os anexos do PNCP. Faça upload manual.');
				return;
			}

			// Processa ZIPs e PDFs (reaproveita a mesma lógica do handleFileChange)
			const { extractPdfsFromZip } = await import('@/lib/zip-extract');
			const zipFiles = files.filter(f =>
				f.type === 'application/zip' ||
				f.type === 'application/x-zip-compressed' ||
				f.name.toLowerCase().endsWith('.zip')
			);
			const pdfFilesDirect = files.filter(f => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'));

			let pdfsFromZip: File[] = [];
			let zipNames: (string | null)[] = [];
			for (const zip of zipFiles) {
				try {
					const extracted = await extractPdfsFromZip(zip);
					pdfsFromZip.push(...extracted);
					zipNames.push(...extracted.map(() => zip.name));
				} catch (e) {
					console.warn('Erro ao descompactar ZIP do PNCP:', e);
				}
			}

			const allPdfs = [...pdfFilesDirect, ...pdfsFromZip];
			const origins: Array<'pncp' | 'zip' | 'direct'> = [
				...pdfFilesDirect.map(() => 'pncp' as const),
				...pdfsFromZip.map(() => 'zip' as const),
			];
			const allZipNames: (string | null)[] = [
				...pdfFilesDirect.map(() => null),
				...zipNames,
			];

			const oversized = allPdfs.filter(f => f.size > MAX_PDF_SIZE_BYTES);
			if (oversized.length > 0) {
				setError(`Anexo muito grande: ${oversized[0].name} (${(oversized[0].size / 1024 / 1024).toFixed(1)}MB). Faça upload manual.`);
				return;
			}

			if (allPdfs.length > 0) {
				setPdfFiles(allPdfs);
				setFileOrigins(origins);
				setFileZipNames(allZipNames);
				setSelectedForAi(new Set(allPdfs.map((_, i) => i)));
				setSummary('');
				setError(null);
			} else {
				setError('Nenhum PDF encontrado nos anexos do PNCP. Faça upload manual.');
			}
		} catch (e: any) {
			setError(`Erro ao buscar anexos: ${e?.message || 'erro desconhecido'}`);
		} finally {
			setAutoFetching(false);
			setProgress('');
		}
	};

	const gridTemplate = colWidths.map((width) => `${width}px`).join(' ');

	const fetchCompanies = async () => {
		try {
			const res = await fetch('/api/companies');
			const data = await res.json();
			setCompanies(data.companies || []);
		} catch (err) {
			console.error('Erro ao carregar empresas:', err);
		}
	};

	const fetchJobs = async () => {
		const res = await fetch('/api/import-jobs');
		const data = await res.json();
		setJobs(data.jobs || []);
	};

	const startEdit = (job: any, modalidadeValue: string, dataValue: string) => {
		setEditingId(job.id);
		setEditValues({
			processo: job.licitacao?.numeroProcesso || job.numeroProcesso || job.numeroEdital || '',
			modalidade: modalidadeValue === 'Não informado' ? '' : modalidadeValue,
			data: dataValue === '-' ? '' : dataValue,
		});
	};

	const cancelEdit = () => {
		setEditingId(null);
		setEditValues({ processo: '', modalidade: '', data: '' });
	};

	const saveEdit = async (job: any) => {
		if (!job.licitacao?.id) return;
		setSavingId(job.id);
		try {
			const cabecalho = job.licitacao?.cabecalho || {};
			const dadosEstruturados = job.licitacao?.dadosEstruturados || {};
			const dadosCabecalho = dadosEstruturados.cabecalho || {};
			const payload = {
				numeroProcesso: editValues.processo || null,
				cabecalho: {
					...cabecalho,
					modalidade: editValues.modalidade || null,
					dataHorarioSessao: editValues.data || null,
				},
				dadosEstruturados: {
					...dadosEstruturados,
					cabecalho: {
						...dadosCabecalho,
						modalidade: editValues.modalidade || null,
						dataHorarioSessao: editValues.data || null,
					},
					dataEncerramento: editValues.data || null,
				},
			};

			const res = await fetch(`/api/licitacoes/${job.licitacao.id}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(payload),
			});

			if (!res.ok) {
				alert('Erro ao salvar alterações');
				return;
			}

			setJobs((prev) =>
				prev.map((item) => {
					if (item.id !== job.id) return item;
					const updated = {
						...item,
						numeroProcesso: editValues.processo || item.numeroProcesso,
						licitacao: {
							...item.licitacao,
							numeroProcesso: editValues.processo || item.licitacao?.numeroProcesso,
							cabecalho: {
								...item.licitacao?.cabecalho,
								modalidade: editValues.modalidade || null,
								dataHorarioSessao: editValues.data || null,
							},
							dadosEstruturados: {
								...item.licitacao?.dadosEstruturados,
								cabecalho: {
									...item.licitacao?.dadosEstruturados?.cabecalho,
									modalidade: editValues.modalidade || null,
									dataHorarioSessao: editValues.data || null,
								},
								dataEncerramento: editValues.data || null,
							},
						},
					};
					return updated;
				})
			);
			setEditingId(null);
			setEditValues({ processo: '', modalidade: '', data: '' });
		} finally {
			setSavingId(null);
		}
	};

	const handleDeleteJob = async (id: string) => {
		const confirmed = window.confirm("Deseja excluir este edital importado?");
		if (!confirmed) return;
		const res = await fetch(`/api/import-jobs?id=${id}`, { method: "DELETE" });
		if (res.ok) {
			await fetchJobs();
		} else {
			setError("Erro ao excluir o edital");
		}
	};

	const formatDateValue = (value?: string | null) => {
		if (!value) return "-";
		const lower = value.toLowerCase();
		if (
			lower.includes("não informado") ||
			lower.includes("nao informado") ||
			lower.includes("nÃ£o informado") ||
			lower.trim() === "n/a"
		) {
			return "-";
		}
		const asDate = new Date(value);
		if (!Number.isNaN(asDate.getTime())) {
			return asDate.toLocaleDateString("pt-BR");
		}
		if (/__\/__\/\d{4}/.test(value) || /Dia\s+__\/__\/\d{4}/i.test(value)) {
			return "-";
		}
		const dmy = value.match(/(\d{2})\/(\d{2})\/(\d{4})/);
		if (dmy) {
			return `${dmy[1]}/${dmy[2]}/${dmy[3]}`;
		}
		return value;
	};

	const MAX_PDF_SIZE_MB = 25;
	const MAX_PDF_SIZE_BYTES = MAX_PDF_SIZE_MB * 1024 * 1024;
	const [extractingZip, setExtractingZip] = useState(false);

	const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
		const allFiles = Array.from(e.target.files || []);
		if (!allFiles.length) return;

		console.log('[handleFileChange] Arquivos selecionados:', allFiles.map(f => ({ name: f.name, type: f.type, size: f.size })));

		const zipFiles = allFiles.filter(f =>
			f.type === 'application/zip' ||
			f.type === 'application/x-zip-compressed' ||
			f.name.toLowerCase().endsWith('.zip')
		);
		const pdfFilesDirect = allFiles.filter(f => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'));

		console.log('[handleFileChange] ZIPs:', zipFiles.length, 'PDFs diretos:', pdfFilesDirect.length);

		// Descompacta ZIPs e extrai PDFs
		let pdfsFromZip: File[] = [];
		let zipOrigins: Array<'zip'> = [];
		let zipNames: (string | null)[] = [];
		if (zipFiles.length > 0) {
			setExtractingZip(true);
			setError(null);
			try {
				const { extractPdfsFromZip } = await import('@/lib/zip-extract');
				for (const zip of zipFiles) {
					const extracted = await extractPdfsFromZip(zip);
					pdfsFromZip.push(...extracted);
					zipOrigins.push(...extracted.map(() => 'zip' as const));
					zipNames.push(...extracted.map(() => zip.name));
				}
				if (pdfsFromZip.length === 0) {
					setError(`Nenhum PDF encontrado dentro do(s) ZIP(s). Verifique o conteúdo do arquivo.`);
					if (fileInputRef.current) fileInputRef.current.value = '';
					return;
				}
			} catch (err: any) {
				setError(`Erro ao descompactar ZIP: ${err?.message || 'arquivo inválido'}`);
				if (fileInputRef.current) fileInputRef.current.value = '';
				return;
			} finally {
				setExtractingZip(false);
			}
		}

		const files = [...pdfFilesDirect, ...pdfsFromZip];
		const origins: Array<'pncp' | 'zip' | 'direct'> = [
			...pdfFilesDirect.map(() => 'direct' as const),
			...zipOrigins,
		];
		const allZipNames: (string | null)[] = [
			...pdfFilesDirect.map(() => null),
			...zipNames,
		];

		const oversized = files.filter(f => f.size > MAX_PDF_SIZE_BYTES);
		if (oversized.length > 0) {
			setError(`PDF muito grande: ${oversized[0].name} (${(oversized[0].size / 1024 / 1024).toFixed(1)}MB). Limite: ${MAX_PDF_SIZE_MB}MB. Tente comprimir o arquivo.`);
			setPdfFiles([]);
			setFileOrigins([]);
			setFileZipNames([]);
			if (fileInputRef.current) fileInputRef.current.value = '';
			return;
		}
		if (files.length) {
			setPdfFiles(files);
			setFileOrigins(origins);
			setFileZipNames(allZipNames);
			setSelectedForAi(new Set(files.map((_, i) => i)));
			setSummary('');
			setError(null);
		} else {
			setPdfFiles([]);
			setFileOrigins([]);
			setFileZipNames([]);
			setSelectedForAi(new Set());
			setSummary('');
		}
	};

	const toggleFileForAi = (index: number) => {
		setSelectedForAi((prev) => {
			const next = new Set(prev);
			if (next.has(index)) next.delete(index);
			else next.add(index);
			return next;
		});
	};

	// ── Leitura por voz (Web Speech API) ───────────────────────────────────────
	const speakText = (text: string) => {
		if (typeof window === 'undefined' || !window.speechSynthesis) return;
		window.speechSynthesis.cancel();
		const utterance = new SpeechSynthesisUtterance(text);
		utterance.lang = 'pt-BR';
		utterance.rate = 1.0;
		utterance.pitch = 1.0;
		utterance.onend = () => { setIsReading(false); setIsPaused(false); };
		utterance.onerror = () => { setIsReading(false); setIsPaused(false); };
		window.speechSynthesis.speak(utterance);
		setIsReading(true);
		setIsPaused(false);
	};

	const toggleVoice = () => {
		if (typeof window === 'undefined' || !window.speechSynthesis) return;
		if (isReading && !isPaused) {
			window.speechSynthesis.pause();
			setIsPaused(true);
		} else if (isReading && isPaused) {
			window.speechSynthesis.resume();
			setIsPaused(false);
		} else {
			speakText(summary);
		}
	};

	const stopVoice = () => {
		if (typeof window === 'undefined' || !window.speechSynthesis) return;
		window.speechSynthesis.cancel();
		setIsReading(false);
		setIsPaused(false);
	};

	const handlePreview = async () => {
		if (!pdfFiles.length) return;

		if (!selectedCompanyId) {
			setError('Por favor, selecione uma empresa antes de processar o edital');
			return;
		}

		// Arquivos selecionados para leitura pela IA (default: todos)
		const filesForAi = pdfFiles.filter((_, i) => selectedForAi.has(i));
		if (filesForAi.length === 0) {
			setError('Selecione pelo menos um arquivo para a leitura da IA');
			return;
		}

		setLoading(true);
		setError(null);
		setProgress('');
		setProgressStep(0);
		setProgressTotal(0);
		setLiveItems([]);
		setSummary('');
		stopVoice();
		const controller = new AbortController();
		const timeoutMs = 12 * 60 * 1000;
		const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

		try {
			let body: BodyInit;
			let headers: Record<string, string> = {};

			if (filesForAi.length === 1) {
				// Arquivo único: envia binário se pequeno, texto se grande
				const mainFile = filesForAi[0];
				if (mainFile.size > MAX_PDF_SIZE_BYTES) {
					setProgress('Extraindo texto do PDF no navegador (arquivo grande)...');
					const { extractTextFromPdf } = await import('@/lib/pdf-text-extract');
					const extractedText = await extractTextFromPdf(mainFile);
					if (!extractedText || extractedText.length < 100) {
						setError('Não foi possível extrair texto deste PDF. Pode ser um PDF escaneado ou protegido.');
						setLoading(false);
						return;
					}
					body = JSON.stringify({ text: extractedText, filename: mainFile.name });
					headers['Content-Type'] = 'application/json';
				} else {
					body = mainFile;
					headers['Content-Type'] = 'application/pdf';
					headers['X-Filename'] = encodeURIComponent(mainFile.name);
				}
			} else {
				// Múltiplos arquivos: extrai texto de cada um no browser e concatena
				setProgress(`Extraindo texto de ${filesForAi.length} arquivos...`);
				const { extractTextFromPdf } = await import('@/lib/pdf-text-extract');
				const parts: string[] = [];
				for (let i = 0; i < filesForAi.length; i++) {
					const f = filesForAi[i];
					setProgress(`Extraindo texto (${i + 1}/${filesForAi.length}): ${f.name}...`);
					const text = await extractTextFromPdf(f);
					if (text && text.length >= 100) {
						parts.push(`=== ${f.name} ===\n${text}`);
					}
				}
				if (parts.length === 0) {
					setError('Não foi possível extrair texto dos PDFs selecionados. Podem ser PDFs escaneados ou protegidos.');
					setLoading(false);
					return;
				}
				const combinedText = parts.join('\n\n');
				body = JSON.stringify({ text: combinedText, filename: filesForAi.map(f => f.name).join(', ') });
				headers['Content-Type'] = 'application/json';
			}

			const res = await fetch('/api/import-jobs/summary', {
				method: 'POST',
				body,
				headers,
				signal: controller.signal,
			});

			if (!res.ok) {
				try {
					const errData = await res.json();
					if (res.status === 413) {
						setError(`PDF muito grande para envio (${(filesForAi.reduce((sum, f) => sum + f.size, 0) / 1024 / 1024).toFixed(1)}MB). Limite do servidor: ~${MAX_PDF_SIZE_MB}MB. Tente comprimir o arquivo.`);
					} else {
						setError(errData.error || `Erro ao processar o PDF (${res.status})`);
					}
				} catch {
					if (res.status === 413) {
						setError(`PDF muito grande para envio (${(filesForAi.reduce((sum, f) => sum + f.size, 0) / 1024 / 1024).toFixed(1)}MB). Limite do servidor: ~${MAX_PDF_SIZE_MB}MB. Tente comprimir o arquivo.`);
					} else {
						setError(`Erro ao processar o PDF (${res.status})`);
					}
				}
				setLoading(false);
				return;
			}
			if (!res.body) {
				setError('Erro ao processar o PDF: resposta sem stream.');
				setLoading(false);
				return;
			}

			const reader = res.body.getReader();
			const decoder = new TextDecoder();
			let buffer = '';

			while (true) {
				const { done, value } = await reader.read();
				if (done) break;

				buffer += decoder.decode(value, { stream: true });
				const lines = buffer.split('\n');

				buffer = lines[lines.length - 1];

				for (let i = 0; i < lines.length - 1; i++) {
					const line = lines[i].trim();
					if (line.startsWith('data: ')) {
						try {
							const jsonStr = line.slice(6);
							if (jsonStr && jsonStr.length > 2) {
								const data = JSON.parse(jsonStr);									if (data.items_batch && Array.isArray(data.items_batch)) {
										setLiveItems(prev => [...prev, ...data.items_batch]);
									}								if (data.progress) {
									setProgress(data.progress);
									// step:0 / total:0 → reset (fase sem rastreamento)
									if (data.step === 0 && data.total === 0) {
										setProgressStep(0);
										setProgressTotal(0);
									// step/total explícitos (blocos da route ou extração paginada)
									} else if (data.step && data.total) {
										setProgressStep(data.step);
										setProgressTotal(data.total);
									} else {
										// fallback: parseia "parte X de Y" ou "Parte X/Y" (parseItemsOnly)
										const m = /parte\s+(\d+)[\/\s]+(?:de\s+)?(\d+)/i.exec(data.progress);
										if (m) {
											setProgressStep(parseInt(m[1], 10));
											setProgressTotal(parseInt(m[2], 10));
										}
									}
								}
								if (data.error) {
									setError(data.error);
									console.error('Stream error:', data.error);
								}
								if (data.done) {
									setSummary(data.summary || '');
									setExtractedData(data.extractedData || null);

									if (data.cabecalho) {
										setForm({
											orgao: data.cabecalho.orgao || form.orgao || '',
											numeroProcesso: data.cabecalho.numeroProcesso || form.numeroProcesso || '',
											numeroEdital: data.cabecalho.numeroEdital || form.numeroEdital || '',
											ano: data.cabecalho.ano || form.ano || '',
										});
									}

									setProgress('');
								}
							}
						} catch (parseErr) {
							console.error('Erro ao parsear resposta SSE:', parseErr);
						}
					}
				}
			}

			if (buffer.trim().startsWith('data: ')) {
				try {
					const jsonStr = buffer.trim().slice(6);
					if (jsonStr && jsonStr.length > 2) {
						const data = JSON.parse(jsonStr);
						if (data.done) {
							setSummary(data.summary || '');
							setExtractedData(data.extractedData || null);

							if (data.cabecalho) {
								setForm({
									orgao: data.cabecalho.orgao || form.orgao || '',
									numeroProcesso: data.cabecalho.numeroProcesso || form.numeroProcesso || '',
									numeroEdital: data.cabecalho.numeroEdital || form.numeroEdital || '',
									ano: data.cabecalho.ano || form.ano || '',
								});
							}


							setProgress('');
							setProgressStep(0);
							setProgressTotal(0);
						}
					}
				} catch (parseErr) {
					console.error('Erro ao parsear última linha SSE:', parseErr);
				}
			}
		} catch (err: any) {
			if (err?.name === 'AbortError') {
				setError('Processamento demorou além do limite. Tente um PDF menor ou execute novamente.');
			} else {
				console.error('[handlePreview] Erro:', err);
				setError(`Erro inesperado ao processar o PDF: ${err?.message || String(err)}`);
			}
		} finally {
			clearTimeout(timeoutId);
			setLoading(false);
		}
	};

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		
		if (!selectedCompanyId) {
			setError('Por favor, selecione uma empresa');
			return;
		}
		
		setLoading(true);
		setError(null);
		try {
			// Mesclar liveItems (extração paginada via SSE) em extractedData.itens
			const mergedExtractedData = extractedData ? { ...extractedData } : {};
			if (liveItems.length > 0) {
				const existingItens = Array.isArray(mergedExtractedData.itens) ? mergedExtractedData.itens : [];
				const existingKeys = new Set(existingItens.map((it: any) => String(it?.numero || it?.item || "")));
				const mergedItens = [...existingItens];
				for (const liveItem of liveItems) {
					const key = String(liveItem?.numero || liveItem?.item || "");
					if (!existingKeys.has(key)) {
						mergedItens.push(liveItem);
						existingKeys.add(key);
					}
				}
				mergedExtractedData.itens = mergedItens;
			}

			const payload = {
				orgao: form.orgao,
				numeroProcesso: form.numeroProcesso,
				numeroEdital: form.numeroEdital,
				ano: form.ano ? parseInt(form.ano, 10) : undefined,
				summary,
				extractedData: mergedExtractedData,
				companyId: selectedCompanyId,
				pncpUrl: pncpUrl || undefined,
			};

			console.log("📤 Enviando payload:", payload);

			const res = await fetch('/api/import-jobs', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(payload),
			});
			if (!res.ok) {
				const data = await res.json();
				setError(data.error || 'Erro ao salvar o edital');
				setLoading(false);
				return;
			}
			const data = await res.json();
			const createdJobId = data?.job?.id || null;

			if (createdJobId && pdfFiles.length) {
				const uploadFormData = new FormData();
				for (const f of pdfFiles) {
					uploadFormData.append('file', f);
				}

				const uploadRes = await fetch(`/api/import-jobs/${createdJobId}/files`, {
					method: 'POST',
					body: uploadFormData,
				});

				if (!uploadRes.ok) {
					const uploadData = await uploadRes.json().catch(() => ({}));
					console.warn('Upload PDF falhou (não crítico):', uploadData.error);
					// Não bloqueia o fluxo — o texto já foi extraído durante o preview
				}
			}

			setForm({ orgao: '', numeroProcesso: '', numeroEdital: '', ano: '' });
			setSelectedCompanyId('');
			setPdfFiles([]);
			setFileOrigins([]);
			setFileZipNames([]);
			setSelectedForAi(new Set());
			setSummary('');
			setExtractedData(null);
			setLiveItems([]);
			if (fileInputRef.current) fileInputRef.current.value = '';

			// Confirmar automaticamente para manter o fluxo completo em uma etapa.
			if (createdJobId) {
				setSavedImportJobId(createdJobId);
				setConfirmingImport(true);
				try {
					const confirmRes = await fetch(`/api/import-jobs/${createdJobId}/confirm`, { method: 'POST' });
					const confirmData = await confirmRes.json().catch(() => ({}));
					if (!confirmRes.ok) {
						setError(`Falha ao confirmar: ${confirmData.error || 'erro desconhecido'}`);
					} else {
						setSavedImportJobId(null);
						setError(null); // limpa qualquer erro residual
						// Redirecionar para a página do Bid criado
						if (confirmData.bidId) {
							router.push(`/bids/${confirmData.bidId}`);
						}
					}
				} catch {
					setError('Erro inesperado ao confirmar a importação');
				} finally {
					setConfirmingImport(false);
				}
			}

			fetchJobs();
		} catch (err) {
			setError('Erro inesperado ao salvar o edital');
		}
		setLoading(false);
	};

	const handleConfirmSavedImport = async () => {
		if (!savedImportJobId) return;
		setConfirmingImport(true);
		setError(null);
		try {
			const res = await fetch(`/api/import-jobs/${savedImportJobId}/confirm`, {
				method: 'POST',
			});

			const data = await res.json().catch(() => ({}));
			if (!res.ok) {
				setError(data.error || 'Falha ao confirmar a importação');
				return;
			}

			setSavedImportJobId(null);
			await fetchJobs();
			alert('Importação confirmada com sucesso.');
		} catch (err) {
			setError('Erro inesperado ao confirmar a importação');
		} finally {
			setConfirmingImport(false);
		}
	};

	const handleCreateManualBid = () => {
		setForm({ orgao: '', numeroProcesso: '', numeroEdital: '', ano: '' });
		setSelectedCompanyId('');
		setPdfFiles([]);
			setFileOrigins([]);
			setFileZipNames([]);
		setSelectedForAi(new Set());
		setSummary('');
		stopVoice();
		setExtractedData(null);
		setError(null);
		setProgress('');
		setProgressStep(0);
		setProgressTotal(0);
		setLiveItems([]);
		setSavedImportJobId(null);
		if (fileInputRef.current) fileInputRef.current.value = '';
	};

	return (
		<div className="space-y-6">
<PageHeader
			title="Análise de Edital com IA"
			subtitle="A IA lê o edital e devolve os itens, os documentos de habilitação exigidos e os riscos de desclassificação."
			breadcrumbs={[{ label: "Início", href: "/" }, { label: "Análise com IA" }]}
			actions={
				<span className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700">
				<span className={`h-2 w-2 rounded-full ${autoFetching ? "bg-blue-500 animate-pulse" : summary ? "bg-emerald-500" : pdfFiles.length ? "bg-amber-400" : "bg-slate-400"}`} />
				{autoFetching ? "Buscando anexos..." : summary ? "Resumo gerado" : pdfFiles.length ? `${pdfFiles.length} PDF${pdfFiles.length > 1 ? 's' : ''} carregado${pdfFiles.length > 1 ? 's' : ''}` : "Aguardando PDF"}
				</span>
			}
		/>

			{error && (
				<div className="flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-red-900 shadow-sm">
					<span className="mt-1 text-red-500">⚠️</span>
					<div>
						<p className="font-semibold">Erro ao processar</p>
						<p className="text-sm text-red-700">{error}</p>
					</div>
				</div>
			)}
			{progress && (
				<div className="rounded-2xl border border-blue-200 bg-gradient-to-r from-blue-50 to-indigo-50 p-4 shadow-sm">
					<div className="mb-2 flex items-center justify-between">
						<div className="flex items-center gap-2">
							<span className="h-2.5 w-2.5 animate-ping rounded-full bg-blue-500" aria-hidden="true" />
							<p className="text-xs font-semibold uppercase tracking-wide text-blue-700">Processando</p>
						</div>
						{progressTotal > 0 && (
							<span className="text-xs font-medium text-blue-600">
								{progressStep}/{progressTotal} — {Math.round((progressStep / progressTotal) * 100)}%
							</span>
						)}
					</div>
					{progressTotal > 0 && (
						<div className="mb-2 h-2 w-full overflow-hidden rounded-full bg-blue-200">
							<div
								className="h-2 rounded-full bg-blue-500 transition-all duration-500 ease-out"
								style={{ width: `${Math.round((progressStep / progressTotal) * 100)}%` }}
							/>
						</div>
					)}
					<p className="text-sm text-blue-800">{progress}</p>
				</div>
			)}

			<Card>
				<CardHeader>
					<CardTitle>Novo edital</CardTitle>
				</CardHeader>
				<CardContent>
					<form onSubmit={handleSubmit} className="grid gap-4">
						<label className="flex w-full cursor-pointer flex-col items-start justify-center gap-2 rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 px-4 py-6 text-sm font-medium text-slate-700 transition hover:border-slate-400 hover:bg-slate-100">
							<span className="text-xs uppercase tracking-wide text-slate-500">Upload do PDF ou ZIP</span>
						<span className="text-base text-slate-900">Arraste ou selecione os arquivos</span>
						<span className="text-xs text-slate-500">PDFs e ZIPs aceitos. ZIPs são descompactados automaticamente.</span>
						{extractingZip && (
							<span className="text-xs text-blue-600 animate-pulse">Descompactando ZIP...</span>
						)}
						{pdfFiles.length > 0 && (
							<div className="mt-2 w-full">
								<div className="mb-1 flex items-center justify-between">
									<span className="text-xs font-medium text-slate-600">
										Enviar para IA: {selectedForAi.size} de {pdfFiles.length}
									</span>
									<div className="flex gap-2">
										<button type="button" onClick={() => setSelectedForAi(new Set(pdfFiles.map((_, i) => i)))} className="text-xs text-blue-600 hover:underline">Todos</button>
										<button type="button" onClick={() => setSelectedForAi(new Set())} className="text-xs text-slate-500 hover:underline">Nenhum</button>
									</div>
								</div>
								{/* Pasta virtual: arquivos do PNCP */}
								{fileOrigins.includes('pncp') && (
									<div className="mb-2 rounded-lg border border-blue-200 bg-blue-50/50 p-2">
										<div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-blue-700">
											<span>📂</span> Anexos baixados do PNCP
										</div>
										<ul className="ml-4 space-y-0.5">
											{pdfFiles.map((f, i) => fileOrigins[i] === 'pncp' && (
												<li key={i} className="flex items-center gap-2 text-xs text-slate-600">
													<input
														type="checkbox"
														checked={selectedForAi.has(i)}
														onChange={() => toggleFileForAi(i)}
														className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
													/>
													<span className={selectedForAi.has(i) ? "text-slate-700" : "text-slate-400 line-through"}>{f.name}</span>
													<span className="text-slate-400">({(f.size / 1024 / 1024).toFixed(1)}MB)</span>
												</li>
											)).filter(Boolean)}
										</ul>
									</div>
								)}
								{/* Pasta virtual: arquivos extraídos de ZIP */}
								{fileOrigins.includes('zip') && (
									<div className="mb-2 rounded-lg border border-amber-200 bg-amber-50/50 p-2">
										{Array.from(new Set(fileZipNames.filter(Boolean))).map((zipName) => (
											<div key={zipName}>
												<div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-amber-700">
													<span>📦</span> Extraído de: {zipName}
												</div>
												<ul className="ml-4 space-y-0.5">
													{pdfFiles.map((f, i) => fileOrigins[i] === 'zip' && fileZipNames[i] === zipName && (
														<li key={i} className="flex items-center gap-2 text-xs text-slate-600">
															<input
																type="checkbox"
																checked={selectedForAi.has(i)}
																onChange={() => toggleFileForAi(i)}
																className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
															/>
															<span className={selectedForAi.has(i) ? "text-slate-700" : "text-slate-400 line-through"}>{f.name}</span>
															<span className="text-slate-400">({(f.size / 1024 / 1024).toFixed(1)}MB)</span>
														</li>
													)).filter(Boolean)}
												</ul>
											</div>
										))}
									</div>
								)}
								{/* Pasta virtual: upload manual */}
								{fileOrigins.includes('direct') && (
									<div className="mb-2 rounded-lg border border-slate-200 bg-slate-50 p-2">
										<div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-slate-600">
											<span>📎</span> Upload manual
										</div>
										<ul className="ml-4 space-y-0.5">
											{pdfFiles.map((f, i) => fileOrigins[i] === 'direct' && (
												<li key={i} className="flex items-center gap-2 text-xs text-slate-600">
													<input
														type="checkbox"
														checked={selectedForAi.has(i)}
														onChange={() => toggleFileForAi(i)}
														className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
													/>
													<span className={selectedForAi.has(i) ? "text-slate-700" : "text-slate-400 line-through"}>{f.name}</span>
													<span className="text-slate-400">({(f.size / 1024 / 1024).toFixed(1)}MB)</span>
												</li>
											)).filter(Boolean)}
										</ul>
									</div>
								)}
							</div>
						)}
						<input
							ref={fileInputRef}
							type="file"
							accept="application/pdf,application/zip,application/x-zip-compressed,.zip"
							multiple
								className="hidden"
								onChange={handleFileChange}
							/>
						</label>
						<div className="grid gap-3">
							<div className="flex flex-col gap-2">
								<label className="text-sm font-medium text-slate-700">
									Empresa que vai participar da licitação <span className="text-red-600">*</span>
								</label>
								<select
									value={selectedCompanyId}
									onChange={(e) => setSelectedCompanyId(e.target.value)}
									required
									className={`rounded-lg border px-3 py-2 text-sm focus:outline-none ${
										!selectedCompanyId 
											? 'border-red-300 bg-red-50 text-slate-700 focus:border-red-500' 
											: 'border-slate-300 bg-white text-slate-900 focus:border-slate-500'
									}`}
								>
									<option value="">⚠️ Selecione uma empresa obrigatoriamente...</option>
									{companies.map(company => (
										<option key={company.id} value={company.id}>
											{company.name} {company.cnpj ? `(${company.cnpj})` : ''}
										</option>
									))}
								</select>
							</div>
						</div>
						<div className="flex flex-wrap gap-2 items-center justify-between">
							<div className="flex flex-wrap items-center gap-2">
								<Button type="button" onClick={handlePreview} disabled={loading || !pdfFiles.length} className="bg-slate-900 text-white hover:bg-slate-800">
									{loading ? "Processando..." : "Visualizar PDF e Resumir"}
								</Button>
							<Button type="button" variant="outline" className="border-slate-300 text-slate-900 hover:bg-slate-100" onClick={handleCreateManualBid}>
								Nova Importação
								</Button>
							</div>
							{summary && (
								<span className="inline-flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-1 text-sm font-medium text-emerald-700 border border-emerald-200">✅ Resumo gerado</span>
							)}
						{!summary && liveItems.length > 0 && (
							<span className="inline-flex items-center gap-2 rounded-full bg-blue-50 px-3 py-1 text-sm font-medium text-blue-700 border border-blue-200">
								⏳ {liveItems.length} iten(s) extraído(s)...
							</span>
						)}
					</div>
					{(summary || liveItems.length > 0) && (
						<div className="mt-4 rounded-2xl border border-slate-200 bg-white shadow-sm">
							<div className="space-y-3 rounded-2xl border border-slate-200 bg-white shadow-sm">
								<div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
									<div>
										<p className="text-xs uppercase tracking-wide text-slate-500">Resultado</p>
										<p className="text-sm font-semibold text-slate-900">Resumo estruturado</p>
									</div>
									<div className="flex items-center gap-2">
										{summary && (
											<>
												<button
													type="button"
													onClick={toggleVoice}
													className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700 border border-indigo-200 transition hover:bg-indigo-100"
												>
													{isReading && !isPaused ? "⏸ Pausar" : isPaused ? "▶ Retomar" : "🔊 Ouvir resumo"}
												</button>
												{isReading && (
													<button
														type="button"
														onClick={stopVoice}
														className="inline-flex items-center gap-1.5 rounded-full bg-red-50 px-3 py-1 text-xs font-semibold text-red-700 border border-red-200 transition hover:bg-red-100"
													>
														⏹ Parar
													</button>
												)}
											</>
										)}
										{summary ? (
											<span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 border border-emerald-200">Pronto</span>
									) : (
										<span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700 border border-blue-200 animate-pulse">
											Extraindo itens...
										</span>
									)}
									</div>
								</div>
								<div className="px-4 pb-4">
									<PreviewEditalTabs summary={summary} extractedData={extractedData} liveItems={liveItems} />
								</div>
							</div>
						</div>
					)}

					<Button type="submit" disabled={loading} className="h-11 rounded-xl bg-emerald-600 text-white transition hover:bg-emerald-500 disabled:opacity-60">
							{loading ? "Salvando..." : "Salvar e importar"}
						</Button>
					</form>
				</CardContent>
			</Card>
			<Card>
				<CardHeader>
					<CardTitle>Editais importados</CardTitle>
				</CardHeader>
				<CardContent>
					{confirmingImport && (
						<div className="mb-4 flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-amber-900">
							<span className="h-4 w-4 animate-spin rounded-full border-2 border-amber-600 border-t-transparent" />
							<p className="text-sm font-medium">Confirmando importação...</p>
						</div>
					)}
					<div className="rounded-xl border border-slate-200 bg-white">
						<div
							className="grid items-center gap-2 bg-slate-50 px-4 py-2 text-[10px] font-semibold uppercase tracking-wide text-slate-600"
							style={{ gridTemplateColumns: gridTemplate }}
						>
							<div className="relative pr-3">
								Empresa
								<button
									type="button"
									className="absolute right-0 top-0 h-full w-2 cursor-col-resize"
									onMouseDown={(event) => {
										setDragColIndex(0);
										dragStartX.current = event.clientX;
										dragStartWidth.current = colWidths[0];
									}}
									aria-label="Redimensionar coluna Empresa"
								/>
							</div>
							<div className="relative pr-3">
								Órgão
								<button
									type="button"
									className="absolute right-0 top-0 h-full w-2 cursor-col-resize"
									onMouseDown={(event) => {
										setDragColIndex(1);
										dragStartX.current = event.clientX;
										dragStartWidth.current = colWidths[1];
									}}
									aria-label="Redimensionar coluna Órgão"
								/>
							</div>
							<div className="relative pr-3">
								Processo
								<button
									type="button"
									className="absolute right-0 top-0 h-full w-2 cursor-col-resize"
									onMouseDown={(event) => {
										setDragColIndex(2);
										dragStartX.current = event.clientX;
										dragStartWidth.current = colWidths[2];
									}}
									aria-label="Redimensionar coluna Processo"
								/>
							</div>
							<div className="relative pr-3">
								Modalidade
								<button
									type="button"
									className="absolute right-0 top-0 h-full w-2 cursor-col-resize"
									onMouseDown={(event) => {
										setDragColIndex(3);
										dragStartX.current = event.clientX;
										dragStartWidth.current = colWidths[3];
									}}
									aria-label="Redimensionar coluna Modalidade"
								/>
							</div>
							<div className="relative pr-3">
								Licitação
								<button
									type="button"
									className="absolute right-0 top-0 h-full w-2 cursor-col-resize"
									onMouseDown={(event) => {
										setDragColIndex(4);
										dragStartX.current = event.clientX;
										dragStartWidth.current = colWidths[4];
									}}
									aria-label="Redimensionar coluna Licitação"
								/>
							</div>
							<div className="relative pr-3">
								Data
								<button
									type="button"
									className="absolute right-0 top-0 h-full w-2 cursor-col-resize"
									onMouseDown={(event) => {
										setDragColIndex(5);
										dragStartX.current = event.clientX;
										dragStartWidth.current = colWidths[5];
									}}
									aria-label="Redimensionar coluna Data"
								/>
							</div>
							<div className="relative pr-3">
								Excluir
								<button
									type="button"
									className="absolute right-0 top-0 h-full w-2 cursor-col-resize"
									onMouseDown={(event) => {
										setDragColIndex(6);
										dragStartX.current = event.clientX;
										dragStartWidth.current = colWidths[6];
									}}
									aria-label="Redimensionar coluna Excluir"
								/>
							</div>
						</div>
						<ul className="divide-y divide-slate-100 text-[11px] text-slate-800">
						{jobs.map(job => {
							const modalidade = (job as any).Licitacoes?.cabecalho?.modalidade || (job as any).Licitacoes?.dadosEstruturados?.cabecalho?.modalidade;
							const rawModalidadeBase = typeof modalidade === "string" ? modalidade.trim() : "";
							const modalidadeBase = /n[aã]o informado/i.test(rawModalidadeBase) ? "" : rawModalidadeBase;
							const objetoTexto =
								(job as any).Licitacoes?.bloco2_objeto ||
								(job as any).Licitacoes?.dadosEstruturados?.objeto ||
								"";
							const modalidadeTexto = `${modalidadeBase} ${objetoTexto} ${(job as any).Licitacoes?.bid?.description || ""} ${(job as any).Licitacoes?.bid?.title || ""}`;
							const lower = modalidadeTexto.toLowerCase();
							const modalidades: string[] = [];

							if (/dispensa(\s+eletr[oô]nica)?/i.test(lower)) modalidades.push("Dispensa Eletrônica");
							if (/inexigibilid/i.test(lower)) modalidades.push("Inexigibilidade");
							if (/sele[cç][aã]o\s+com\s+disputa/i.test(lower)) modalidades.push("Seleção com Disputa");
							if (/preg[aã]o|pre{0,2}g[aã]o/i.test(lower)) modalidades.push("Pregão Eletrônico");
							if (/registro\s*de\s*pre[cç]o[s]?/i.test(lower)) modalidades.push("Registro de Preço");
							if (/aquisi[cç][aã]o/i.test(lower)) modalidades.push("Aquisição");
							if (/compra(s)?/i.test(lower)) modalidades.push("Compra");
							if (/concorr[eê]ncia/i.test(lower)) modalidades.push("Concorrência");
							if (/convite/i.test(lower)) modalidades.push("Convite");

							const modalidadeDetectada = Array.from(new Set(modalidades)).join(" / ");
							const modalidadeDisplay = modalidadeBase || modalidadeDetectada || "Não informado";
							const licitacaoId = (job as any).Licitacoes?.id || (job as any).licicitacaoId || null;
							const dataLicitacaoSource =
								(job as any).Licitacoes?.cabecalho?.dataHorarioSessao ||
								(job as any).Licitacoes?.dadosEstruturados?.dataEncerramento ||
								(job as any).Licitacoes?.bid?.openDate ||
								(job as any).Licitacoes?.dadosEstruturados?.dataPublicacao ||
								(job as any).Licitacoes?.dadosEstruturados?.cabecalho?.dataPublicacao ||
								(job as any).Licitacoes?.cabecalho?.dataPublicacao ||
								null;
							const dataEncerramento =
								(job as any).Licitacoes?.dadosEstruturados?.dataEncerramento ||
								(job as any).Licitacoes?.dadosEstruturados?.analise?.resumoExecutivo?.dataHoraSessao ||
								(job as any).Licitacoes?.dadosEstruturados?.cabecalho?.dataHorarioSessao ||
								(job as any).Licitacoes?.cabecalho?.dataHorarioSessao ||
								null;
							const dataDisplay =
								formatDateValue(dataLicitacaoSource) !== "-"
									? dataLicitacaoSource
									: formatDateValue(dataEncerramento) !== "-"
									? dataEncerramento
									: null;
							const empresa = (job as any).company?.name || "-";
							const processoBase = (job as any).Licitacoes?.numeroProcesso || job.numeroProcesso || job.numeroEdital || "N/A";
							const processo = `${processoBase}${job.ano ? `/${job.ano}` : ""}`;
							const dataText = formatDateValue(dataDisplay);
							const isEditing = editingId === job.id;

							return (
								<li key={job.id} className="px-4 py-2.5">
									<div className="grid items-center gap-2" style={{ gridTemplateColumns: gridTemplate }}>
										<div className="min-w-0">
											<p className="truncate font-semibold text-slate-900" title={empresa}>{empresa}</p>
										</div>
										<div className="min-w-0">
											<p className="truncate text-slate-700" title={job.orgao || "-"}>{job.orgao || "-"}</p>
										</div>
										<div className="min-w-0">
											{isEditing ? (
												<Input
													value={editValues.processo}
													onChange={(e) => setEditValues((prev) => ({ ...prev, processo: e.target.value }))}
													className="h-6 px-1 text-[10px]"
												/>
											) : (
												<span className="truncate text-slate-600" title={processo}>{processo}</span>
											)}
										</div>
										<div className="min-w-0">
											{isEditing ? (
												<Input
													value={editValues.modalidade}
													onChange={(e) => setEditValues((prev) => ({ ...prev, modalidade: e.target.value }))}
													className="h-6 px-1 text-[10px]"
												/>
											) : (
												<span className="inline-flex items-center rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 border border-amber-200 truncate">
													{modalidadeDisplay}
												</span>
											)}
										</div>
										<div>
											{licitacaoId ? (
												<Link
													href={`/bids/${licitacaoId}`}
													className="inline-flex items-center rounded-md border border-slate-300 px-2 py-0.5 text-[10px] text-slate-900 hover:bg-slate-100"
												>
													Licitação
												</Link>
											) : (
												<span className="inline-flex items-center rounded-md border border-slate-200 px-2 py-0.5 text-[10px] text-slate-400">
													Licitação
												</span>
											)}
										</div>
										<div className="text-slate-600 whitespace-nowrap">
											{isEditing ? (
												<Input
													value={editValues.data}
													onChange={(e) => setEditValues((prev) => ({ ...prev, data: e.target.value }))}
													placeholder="dd/mm/aaaa"
													className="h-6 px-1 text-[10px]"
												/>
											) : (
												dataText
											)}
										</div>
										<div>
											<div className="flex items-center gap-1">
												{isEditing ? (
													<>
														<button
															type="button"
															onClick={() => saveEdit(job)}
															disabled={savingId === job.id}
															className="inline-flex items-center rounded-md border border-emerald-300 px-2 py-0.5 text-[10px] text-emerald-700 hover:bg-emerald-50 disabled:opacity-60"
														>
															Salvar
														</button>
														<button
															type="button"
															onClick={cancelEdit}
															className="inline-flex items-center rounded-md border border-slate-300 px-2 py-0.5 text-[10px] text-slate-700 hover:bg-slate-100"
														>
															Cancelar
														</button>
													</>
												) : (
													<>
														<button
															type="button"
															onClick={() => startEdit(job, modalidadeDisplay, dataText)}
															className="inline-flex items-center rounded-md border border-slate-300 px-2 py-0.5 text-[10px] text-slate-700 hover:bg-slate-100"
														>
															Editar
														</button>
														<button
															type="button"
															onClick={() => handleDeleteJob(job.id)}
															className="inline-flex items-center rounded-md border border-red-300 px-2 py-0.5 text-[10px] text-red-700 hover:bg-red-50"
														>
															Excluir
														</button>
													</>
												)}
											</div>
										</div>
									</div>
								</li>
							);
						})}
						</ul>
					</div>
				</CardContent>
			</Card>
		</div>
	);
}
