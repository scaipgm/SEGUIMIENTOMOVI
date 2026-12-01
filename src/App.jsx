import React, { useState, useEffect, useMemo } from 'react';
import { supabase } from './supabaseClient';
import {
  Folder, FileSpreadsheet, Search, Plus, ClipboardPaste, LogOut,
  Eye, Edit3, Users, Calendar, Clock, CheckCircle2, AlertCircle,
  ChevronRight, Home, X, Save, Trash2, MessageSquare
} from 'lucide-react';

const TURNOS = ['Turno Mañana', 'Turno Tarde', 'Terreno'];

export default function App() {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);

  // Datos principales
  const [profiles, setProfiles] = useState([]);
  const [orders, setOrders] = useState([]);
  const [options, setOptions] = useState([]);

  // Navegación estilo Drive
  const [selectedTurno, setSelectedTurno] = useState(null);
  const [selectedVendedor, setSelectedVendedor] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Presencia en tiempo real (quién está viendo/editando qué perfil)
  const [activeViewers, setActiveViewers] = useState([]);
  const [isEditingMode, setIsEditingMode] = useState(false);

  // Modales
  const [showPasteModal, setShowPasteModal] = useState(false);
  const [showAddOptionModal, setShowAddOptionModal] = useState(null); // 'estado' | 'horario'
  const [editingOrder, setEditingOrder] = useState(null);
  const [selectedOrderDetail, setSelectedOrderDetail] = useState(null);

  // 1. Verificar sesión de usuario
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      if (session) loadUserData(session.user.id);
      else setLoading(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      if (session) loadUserData(session.user.id);
      else {
        setProfile(null);
        setLoading(false);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  // 2. Cargar perfil, lista de vendedores, órdenes y opciones
  async function loadUserData(userId) {
    setLoading(true);
    const { data: userProf } = await supabase.from('profiles').select('*').eq('id', userId).single();
    setProfile(userProf);

    if (userProf?.role === 'vendedor') {
      setSelectedTurno(userProf.turno);
      setSelectedVendedor(userProf);
    }

    await Promise.all([fetchProfiles(), fetchOrders(), fetchOptions()]);
    setLoading(false);
  }

  async function fetchProfiles() {
    const { data } = await supabase.from('profiles').select('*').order('full_name');
    if (data) setProfiles(data);
  }

  async function fetchOrders() {
    const { data } = await supabase.from('orders').select('*').order('created_at', { ascending: false });
    if (data) setOrders(data);
  }

  async function fetchOptions() {
    const { data } = await supabase.from('custom_options').select('*').order('created_at');
    if (data) setOptions(data);
  }

  // 3. Suscripción Realtime a cambios en órdenes y opciones
  useEffect(() => {
    if (!session) return;

    const ordersChannel = supabase
      .channel('public:orders')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => {
        fetchOrders();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'custom_options' }, () => {
        fetchOptions();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(ordersChannel);
    };
  }, [session]);

  // 4. Presencia en tiempo real por cuaderno de vendedor
  useEffect(() => {
    if (!profile || !selectedVendedor) {
      setActiveViewers([]);
      return;
    }

    const roomName = `cuaderno-${selectedVendedor.id}`;
    const presenceChannel = supabase.channel(roomName, {
      config: { presence: { key: profile.id } },
    });

    presenceChannel
      .on('presence', { event: 'sync' }, () => {
        const state = presenceChannel.presenceState();
        const usersInRoom = Object.values(state)
          .flat()
          .filter((u) => u.user_id !== profile.id);
        setActiveViewers(usersInRoom);
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await presenceChannel.track({
            user_id: profile.id,
            full_name: profile.full_name,
            role: profile.role,
            action: isEditingMode || Boolean(editingOrder) ? 'editando' : 'viendo',
          });
        }
      });

    return () => {
      supabase.removeChannel(presenceChannel);
    };
  }, [profile, selectedVendedor, isEditingMode, editingOrder]);

  // Filtrado de órdenes según búsqueda y carpeta actual
  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((order) => {
      // Si hay búsqueda global, buscar en todo lo visible para el usuario
      if (q) {
        const vend = profiles.find((p) => p.id === order.vendedor_id);
        return (
          order.numero_orden?.toLowerCase().includes(q) ||
          order.nombre_cliente?.toLowerCase().includes(q) ||
          order.dni?.toLowerCase().includes(q) ||
          order.numero_principal?.toLowerCase().includes(q) ||
          order.orden_t3?.toLowerCase().includes(q) ||
          vend?.full_name?.toLowerCase().includes(q)
        );
      }
      if (selectedVendedor) return order.vendedor_id === selectedVendedor.id;
      if (selectedTurno) return order.turno === selectedTurno;
      return true;
    });
  }, [orders, searchQuery, selectedVendedor, selectedTurno, profiles]);

  const estadosList = options.filter((o) => o.category === 'estado');
  const horariosList = options.filter((o) => o.category === 'horario');

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-sky-600"></div>
      </div>
    );
  }

  if (!session || !profile) {
    return <LoginScreen />;
  }

  const isAdmin = profile.role === 'admin';

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      {/* Barra superior estilo Google Drive */}
      <header className="bg-white border-b border-slate-200 px-4 py-3 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="bg-sky-600 text-white p-2 rounded-xl font-bold text-lg tracking-tight">
              MT
            </div>
            <div>
              <h1 className="font-bold text-slate-800 leading-tight">Movistar Teki Drive</h1>
              <span className="text-xs text-slate-500">
                {profile.full_name} •{' '}
                <strong className={isAdmin ? 'text-sky-600' : 'text-emerald-600'}>
                  {isAdmin ? 'Administrador' : `Asesor (${profile.turno})`}
                </strong>
              </span>
            </div>
          </div>

          {/* Buscador Global Instantáneo */}
          <div className="flex-1 max-w-xl relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar por DNI, N° Orden, Orden T3, Nombre, Teléfono o Asesor..."
              className="w-full pl-10 pr-8 py-2 bg-slate-100 border border-transparent focus:bg-white focus:border-sky-500 rounded-full text-sm outline-none transition"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {isAdmin && (
              <button
                onClick={() => setShowPasteModal(true)}
                className="flex items-center gap-2 bg-sky-600 hover:bg-sky-700 text-white px-4 py-2 rounded-lg text-sm font-medium shadow-sm transition cursor-pointer"
              >
                <ClipboardPaste className="w-4 h-4" />
                Pegar Planilla
              </button>
            )}
            <button
              onClick={() => supabase.auth.signOut()}
              className="p-2 text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-lg transition cursor-pointer"
              title="Cerrar sesión"
            >
              <LogOut className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* Banner de Presencia Colaborativa en Tiempo Real */}
      {activeViewers.length > 0 && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-2">
          <div className="max-w-7xl mx-auto flex flex-wrap items-center gap-3 text-sm text-amber-900">
            <span className="relative flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-500 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-amber-600"></span>
            </span>
            {activeViewers.map((viewer) => (
              <span key={viewer.user_id} className="font-medium">
                <strong>{viewer.full_name}</strong> ({viewer.role === 'admin' ? 'Admin' : 'Asesor'}) está{' '}
                <span className="underline font-semibold">
                  {viewer.action === 'editando' ? 'editando este perfil' : 'viendo este perfil'}
                </span>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Contenido Principal */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 space-y-6">
        {/* Breadcrumbs estilo Drive (Solo Admin navega entre carpetas) */}
        {isAdmin && !searchQuery && (
          <nav className="flex items-center gap-2 text-sm text-slate-600 bg-white px-4 py-2.5 rounded-xl border border-slate-200">
            <button
              onClick={() => {
                setSelectedTurno(null);
                setSelectedVendedor(null);
              }}
              className="flex items-center gap-1.5 hover:text-sky-600 font-medium cursor-pointer"
            >
              <Home className="w-4 h-4" /> Mi Unidad (Turnos)
            </button>
            {selectedTurno && (
              <>
                <ChevronRight className="w-4 h-4 text-slate-400" />
                <button
                  onClick={() => setSelectedVendedor(null)}
                  className="hover:text-sky-600 font-medium cursor-pointer"
                >
                  {selectedTurno}
                </button>
              </>
            )}
            {selectedVendedor && (
              <>
                <ChevronRight className="w-4 h-4 text-slate-400" />
                <span className="font-semibold text-slate-900">
                  Cuaderno de {selectedVendedor.full_name}
                </span>
              </>
            )}
          </nav>
        )}

        {/* VISTA 1: Carpetas de Turnos (Admin en raíz) */}
        {isAdmin && !selectedTurno && !searchQuery && (
          <section className="space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500">
              Carpetas por Turno
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {TURNOS.map((turno) => {
                const countVendedores = profiles.filter((p) => p.turno === turno && p.role === 'vendedor').length;
                const countOrdenes = orders.filter((o) => o.turno === turno).length;
                return (
                  <button
                    key={turno}
                    onClick={() => setSelectedTurno(turno)}
                    className="flex items-center gap-4 p-5 bg-white border border-slate-200 rounded-2xl hover:border-sky-400 hover:shadow-md transition text-left cursor-pointer group"
                  >
                    <div className="p-3 bg-sky-50 text-sky-600 rounded-xl group-hover:bg-sky-600 group-hover:text-white transition">
                      <Folder className="w-7 h-7" />
                    </div>
                    <div>
                      <h3 className="font-bold text-slate-800 text-base">{turno}</h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {countVendedores} asesores • {countOrdenes} solicitudes
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* VISTA 2: Cuadernos de Asesores dentro de un Turno */}
        {isAdmin && selectedTurno && !selectedVendedor && !searchQuery && (
          <section className="space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500">
              Cuadernos de Ventas — {selectedTurno}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
              {profiles
                .filter((p) => p.turno === selectedTurno && p.role === 'vendedor')
                .map((vend) => {
                  const total = orders.filter((o) => o.vendedor_id === vend.id).length;
                  return (
                    <button
                      key={vend.id}
                      onClick={() => setSelectedVendedor(vend)}
                      className="flex items-center gap-4 p-4 bg-white border border-slate-200 rounded-xl hover:border-emerald-400 hover:shadow-sm transition text-left cursor-pointer"
                    >
                      <div className="p-2.5 bg-emerald-50 text-emerald-600 rounded-lg">
                        <FileSpreadsheet className="w-6 h-6" />
                      </div>
                      <div>
                        <h3 className="font-semibold text-slate-800">{vend.full_name}</h3>
                        <p className="text-xs text-slate-500">{total} registros cargados</p>
                      </div>
                    </button>
                  );
                })}
            </div>
          </section>
        )}

        {/* VISTA 3: Tabla de Planilla (Dentro de un Cuaderno o en Búsqueda Global) */}
        {(selectedVendedor || searchQuery) && (
          <section className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-bold text-slate-800 text-lg">
                  {searchQuery
                    ? `Resultados de búsqueda (${filteredOrders.length})`
                    : `Planilla de Ventas — ${selectedVendedor.full_name}`}
                </h2>
                <p className="text-xs text-slate-500">
                  Haz clic en cualquier fila para ver la observación completa
                </p>
              </div>

              {isAdmin && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => setIsEditingMode(!isEditingMode)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer ${
                      isEditingMode
                        ? 'bg-amber-100 border-amber-300 text-amber-900'
                        : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {isEditingMode ? 'Modo Edición Activo' : 'Activar Modo Edición'}
                  </button>
                  <button
                    onClick={() => setShowAddOptionModal('estado')}
                    className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-medium cursor-pointer"
                  >
                    + Agregar Estado
                  </button>
                  <button
                    onClick={() => setShowAddOptionModal('horario')}
                    className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-medium cursor-pointer"
                  >
                    + Agregar Horario
                  </button>
                </div>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                    <th className="py-3 px-4">N° Orden</th>
                    <th className="py-3 px-4">Cliente</th>
                    <th className="py-3 px-4">DNI</th>
                    <th className="py-3 px-4">Tel. Principal</th>
                    <th className="py-3 px-4">Plan</th>
                    <th className="py-3 px-4">Estado</th>
                    <th className="py-3 px-4">Orden T3</th>
                    <th className="py-3 px-4">Instalación</th>
                    {searchQuery && <th className="py-3 px-4">Asesor</th>}
                    {isAdmin && <th className="py-3 px-4 text-right">Acciones</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredOrders.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-10 text-center text-slate-400">
                        No hay registros para mostrar.
                      </td>
                    </tr>
                  ) : (
                    filteredOrders.map((order) => {
                      const estadoObj = estadosList.find((e) => e.label === order.estado);
                      const asesorObj = profiles.find((p) => p.id === order.vendedor_id);
                      return (
                        <tr
                          key={order.id}
                          onClick={() => setSelectedOrderDetail(order)}
                          className="hover:bg-sky-50/50 transition cursor-pointer"
                        >
                          <td className="py-3 px-4 font-mono font-semibold text-slate-800">
                            {order.numero_orden}
                          </td>
                          <td className="py-3 px-4 font-medium text-slate-800">
                            {order.nombre_cliente}
                          </td>
                          <td className="py-3 px-4 font-mono text-slate-600">{order.dni}</td>
                          <td className="py-3 px-4 text-slate-600">{order.numero_principal}</td>
                          <td className="py-3 px-4 text-slate-700">{order.plan}</td>
                          <td className="py-3 px-4">
                            <span
                              className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold text-white"
                              style={{ backgroundColor: estadoObj?.color_hex || '#64748b' }}
                            >
                              {order.estado}
                            </span>
                          </td>
                          <td className="py-3 px-4 font-mono text-xs text-slate-600">
                            {order.orden_t3 || '—'}
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-600">
                            <div className="font-medium text-slate-800">
                              {order.dia_instalacion || 'Sin fecha'}
                            </div>
                            <div className="text-slate-400">{order.horario_instalacion}</div>
                          </td>
                          {searchQuery && (
                            <td className="py-3 px-4 text-xs font-medium text-sky-700">
                              {asesorObj?.full_name}
                            </td>
                          )}
                          {isAdmin && (
                            <td
                              className="py-3 px-4 text-right"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                onClick={() => setEditingOrder(order)}
                                className="p-1.5 text-slate-500 hover:text-sky-600 rounded-lg hover:bg-sky-50 cursor-pointer"
                                title="Editar solicitud"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </main>

      {/* Modal: Detalle y Observación de la Solicitud */}
      {selectedOrderDetail && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-xl">
            <div className="flex justify-between items-start">
              <div>
                <span className="text-xs font-mono text-sky-600 font-semibold">
                  ORDEN #{selectedOrderDetail.numero_orden}
                </span>
                <h3 className="text-xl font-bold text-slate-900">
                  {selectedOrderDetail.nombre_cliente}
                </h3>
              </div>
              <button
                onClick={() => setSelectedOrderDetail(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-sm bg-slate-50 p-4 rounded-xl">
              <div>
                <span className="text-slate-400 block text-xs">DNI</span>
                <strong>{selectedOrderDetail.dni}</strong>
              </div>
              <div>
                <span className="text-slate-400 block text-xs">Teléfono Principal</span>
                <strong>{selectedOrderDetail.numero_principal}</strong>
              </div>
              <div>
                <span className="text-slate-400 block text-xs">Plan Contratado</span>
                <strong>{selectedOrderDetail.plan}</strong>
              </div>
              <div>
                <span className="text-slate-400 block text-xs">Orden T3</span>
                <strong>{selectedOrderDetail.orden_t3 || 'Pendiente'}</strong>
              </div>
              <div>
                <span className="text-slate-400 block text-xs">Día Instalación</span>
                <strong>{selectedOrderDetail.dia_instalacion || 'Por definir'}</strong>
              </div>
              <div>
                <span className="text-slate-400 block text-xs">Franja Horaria</span>
                <strong>{selectedOrderDetail.horario_instalacion}</strong>
              </div>
            </div>
            <div>
              <span className="text-xs font-semibold uppercase text-slate-500 flex items-center gap-1.5 mb-1">
                <MessageSquare className="w-3.5 h-3.5" /> Observación Administrativa
              </span>
              <div className="p-3.5 bg-amber-50/70 border border-amber-200 rounded-xl text-sm text-slate-800 min-h-[70px]">
                {selectedOrderDetail.observacion || 'Sin observaciones registradas.'}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Editar Solicitud (Admin) */}
      {editingOrder && (
        <EditOrderModal
          order={editingOrder}
          estados={estadosList}
          horarios={horariosList}
          onClose={() => setEditingOrder(null)}
          onSaved={() => {
            setEditingOrder(null);
            fetchOrders();
          }}
        />
      )}

      {/* Modal: Pegado Masivo desde Planilla Excel */}
      {showPasteModal && (
        <PasteSpreadsheetModal
          profiles={profiles.filter((p) => p.role === 'vendedor')}
          defaultVendedorId={selectedVendedor?.id}
          onClose={() => setShowPasteModal(false)}
          onSuccess={() => {
            setShowPasteModal(false);
            fetchOrders();
          }}
        />
      )}

      {/* Modal: Agregar Estado o Horario Dinámico */}
      {showAddOptionModal && (
        <AddOptionModal
          category={showAddOptionModal}
          onClose={() => setShowAddOptionModal(null)}
          onSaved={() => {
            setShowAddOptionModal(null);
            fetchOptions();
          }}
        />
      )}
    </div>
  );
}

/* --- COMPONENTE DE LOGIN REAL --- */
function LoginScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleLogin(e) {
    e.preventDefault();
    setLoading(true);
    setError('');
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) setError('Credenciales incorrectas. Verifica tu correo y contraseña.');
    setLoading(false);
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-100 p-4">
      <form
        onSubmit={handleLogin}
        className="bg-white p-8 rounded-2xl shadow-lg max-w-md w-full space-y-5 border border-slate-200"
      >
        <div className="text-center">
          <div className="w-12 h-12 bg-sky-600 text-white rounded-2xl flex items-center justify-center font-bold text-xl mx-auto mb-3">
            MT
          </div>
          <h1 className="text-2xl font-bold text-slate-900">Movistar Teki Drive</h1>
          <p className="text-sm text-slate-500">Ingresa con tu cuenta de Asesor o Administrador</p>
        </div>

        {error && (
          <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl">
            {error}
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Correo electrónico</label>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm outline-none focus:border-sky-500"
            placeholder="usuario@movistarteki.com"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Contraseña</label>
          <input
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm outline-none focus:border-sky-500"
            placeholder="••••••••"
          />
        </div>

        <button
          type="submit"
          disabled={loading}
          className="w-full py-2.5 bg-sky-600 hover:bg-sky-700 text-white font-semibold rounded-xl transition cursor-pointer"
        >
          {loading ? 'Ingresando...' : 'Iniciar Sesión'}
        </button>
      </form>
    </div>
  );
}

/* --- MODAL DE PEGADO MASIVO DE EXCEL / SHEETS --- */
function PasteSpreadsheetModal({ profiles, defaultVendedorId, onClose, onSuccess }) {
  const [vendedorId, setVendedorId] = useState(defaultVendedorId || profiles[0]?.id || '');
  const [rawText, setRawText] = useState('');
  const [saving, setSaving] = useState(false);

  // Parsear columnas separadas por tabulación (copiado directo de Excel/Sheets)
  const parsedRows = useMemo(() => {
    if (!rawText.trim()) return [];
    return rawText
      .trim()
      .split('\n')
      .map((line) => {
        const cols = line.split('\t').map((c) => c.trim());
        return {
          numero_orden: cols[0] || '',
          nombre_cliente: cols[1] || '',
          dni: cols[2] || '',
          numero_principal: cols[3] || '',
          plan: cols[4] || '',
          estado: cols[5] || 'Pendiente',
          orden_t3: cols[6] || '',
          dia_instalacion: cols[7] || null,
        };
      })
      .filter((r) => r.numero_orden || r.nombre_cliente);
  }, [rawText]);

  async function handleImport() {
    if (!vendedorId || parsedRows.length === 0) return;
    setSaving(true);
    const selectedVend = profiles.find((p) => p.id === vendedorId);

    const payload = parsedRows.map((row) => ({
      ...row,
      vendedor_id: vendedorId,
      turno: selectedVend?.turno || 'Turno Mañana',
      horario_instalacion: '8:00 AM - 12:00 PM',
    }));

    const { error } = await supabase.from('orders').insert(payload);
    setSaving(false);
    if (!error) onSuccess();
    else alert('Error al importar: verifica que la fecha tenga formato AAAA-MM-DD');
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
      <div className="bg-white rounded-2xl max-w-4xl w-full p-6 space-y-4 shadow-2xl max-h-[90vh] flex flex-col">
        <div className="flex justify-between items-center">
          <h3 className="text-lg font-bold text-slate-900">Pegar Planilla de Ventas (Excel / Sheets)</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Asignar al cuaderno del Asesor:
            </label>
            <select
              value={vendedorId}
              onChange={(e) => setVendedorId(e.target.value)}
              className="w-full p-2.5 border border-slate-300 rounded-xl text-sm"
            >
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name} ({p.turno})
                </option>
              ))}
            </select>
          </div>
          <div className="text-xs text-slate-500 bg-slate-50 p-3 rounded-xl">
            <strong>Orden de columnas al copiar:</strong>
            <br />
            N° Orden | Nombre | DNI | Teléfono | Plan | Estado | Orden T3 | Día Instalación (AAAA-MM-DD)
          </div>
        </div>

        <textarea
          rows={5}
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          placeholder="Pega aquí las filas copiadas directamente desde Excel o Google Sheets (Ctrl+V)..."
          className="w-full p-3 border border-slate-300 rounded-xl text-xs font-mono focus:border-sky-500 outline-none"
        />

        {parsedRows.length > 0 && (
          <div className="flex-1 overflow-auto border border-slate-200 rounded-xl">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-100 text-slate-600">
                <tr>
                  <th className="p-2">N° Orden</th>
                  <th className="p-2">Nombre</th>
                  <th className="p-2">DNI</th>
                  <th className="p-2">Teléfono</th>
                  <th className="p-2">Plan</th>
                  <th className="p-2">Estado</th>
                  <th className="p-2">Orden T3</th>
                  <th className="p-2">Instalación</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {parsedRows.map((r, idx) => (
                  <tr key={idx}>
                    <td className="p-2 font-mono">{r.numero_orden}</td>
                    <td className="p-2">{r.nombre_cliente}</td>
                    <td className="p-2">{r.dni}</td>
                    <td className="p-2">{r.numero_principal}</td>
                    <td className="p-2">{r.plan}</td>
                    <td className="p-2">{r.estado}</td>
                    <td className="p-2">{r.orden_t3}</td>
                    <td className="p-2">{r.dia_instalacion}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button onClick={onClose} className="px-4 py-2 text-sm text-slate-600 hover:bg-slate-100 rounded-xl">
            Cancelar
          </button>
          <button
            onClick={handleImport}
            disabled={saving || parsedRows.length === 0}
            className="px-5 py-2 bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-sm font-semibold rounded-xl cursor-pointer"
          >
            {saving ? 'Guardando...' : `Cargar ${parsedRows.length} registros`}
          </button>
        </div>
      </div>
    </div>
  );
}

/* --- MODAL DE EDICIÓN INDIVIDUAL (ADMIN) --- */
function EditOrderModal({ order, estados, horarios, onClose, onSaved }) {
  const [form, setForm] = useState({ ...order });
  const [saving, setSaving] = useState(false);

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true);
    await supabase
      .from('orders')
      .update({
        estado: form.estado,
        orden_t3: form.orden_t3,
        dia_instalacion: form.dia_instalacion || null,
        horario_instalacion: form.horario_instalacion,
        observacion: form.observacion,
        updated_at: new Date().toISOString(),
      })
      .eq('id', order.id);
    setSaving(false);
    onSaved();
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
      <form onSubmit={handleSave} className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl">
        <div className="flex justify-between items-center">
          <h3 className="font-bold text-slate-900">Editar Orden #{order.numero_orden}</h3>
          <button type="button" onClick={onClose} className="text-slate-400">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Estado</label>
          <select
            value={form.estado}
            onChange={(e) => setForm({ ...form, estado: e.target.value })}
            className="w-full p-2.5 border border-slate-300 rounded-xl text-sm"
          >
            {estados.map((est) => (
              <option key={est.id} value={est.label}>
                {est.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Orden T3</label>
          <input
            type="text"
            value={form.orden_t3 || ''}
            onChange={(e) => setForm({ ...form, orden_t3: e.target.value })}
            className="w-full p-2.5 border border-slate-300 rounded-xl text-sm"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Día Instalación</label>
            <input
              type="date"
              value={form.dia_instalacion || ''}
              onChange={(e) => setForm({ ...form, dia_instalacion: e.target.value })}
              className="w-full p-2.5 border border-slate-300 rounded-xl text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Horario</label>
            <select
              value={form.horario_instalacion}
              onChange={(e) => setForm({ ...form, horario_instalacion: e.target.value })}
              className="w-full p-2.5 border border-slate-300 rounded-xl text-sm"
            >
              {horarios.map((h) => (
                <option key={h.id} value={h.label}>
                  {h.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Observación</label>
          <textarea
            rows={3}
            value={form.observacion || ''}
            onChange={(e) => setForm({ ...form, observacion: e.target.value })}
            className="w-full p-2.5 border border-slate-300 rounded-xl text-sm"
            placeholder="Escribe detalles o motivo de auditoría..."
          />
        </div>

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 text-sm text-slate-600">
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 bg-sky-600 text-white text-sm font-semibold rounded-xl cursor-pointer"
          >
            {saving ? 'Guardando...' : 'Guardar Cambios'}
          </button>
        </div>
      </form>
    </div>
  );
}

/* --- MODAL PARA AGREGAR ESTADOS O HORARIOS PERSONALIZADOS --- */
function AddOptionModal({ category, onClose, onSaved }) {
  const [label, setLabel] = useState('');
  const [color, setColor] = useState('#0284c7');

  async function handleAdd(e) {
    e.preventDefault();
    if (!label.trim()) return;
    await supabase.from('custom_options').insert({
      category,
      label: label.trim(),
      color_hex: color,
    });
    onSaved();
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
      <form onSubmit={handleAdd} className="bg-white rounded-2xl max-w-sm w-full p-6 space-y-4">
        <h3 className="font-bold text-slate-900">
          Agregar nuevo {category === 'estado' ? 'Estado' : 'Horario'}
        </h3>
        <input
          type="text"
          required
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder={category === 'estado' ? 'Ej: Reprogramado cliente' : 'Ej: 5:00 PM - 8:00 PM'}
          className="w-full p-2.5 border border-slate-300 rounded-xl text-sm"
        />
        {category === 'estado' && (
          <div className="flex items-center gap-3">
            <label className="text-xs text-slate-600">Color de etiqueta:</label>
            <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
          </div>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-3 py-1.5 text-sm text-slate-600">
            Cancelar
          </button>
          <button type="submit" className="px-4 py-1.5 bg-sky-600 text-white text-sm rounded-xl">
            Guardar
          </button>
        </div>
      </form>
    </div>
  );
}
